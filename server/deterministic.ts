import { AgentCall, AiProviderError, ParsedTask, ScheduleRequest, ScheduledBlock } from "./aiProvider.js";
import { executeLocalTool } from "./toolService.js";

type ToolExecutor = typeof executeLocalTool;

interface DeadlineReconciliation {
  tasks: ParsedTask[];
  warnings: string[];
}

interface ScheduleOptions {
  startHour?: number;
  startMinute?: number;
  endHour?: number;
  breakMinutes?: number;
}

interface DeterministicSchedule {
  blocks: ScheduledBlock[];
  warnings: string[];
  appliedFixedCommitmentIds: string[];
}

export async function reconcileAgentActionDates(
  calls: AgentCall[],
  now: string,
  timezone: string,
  execute: ToolExecutor = executeLocalTool,
): Promise<AgentCall[]> {
  return Promise.all(calls.map(async (call) => {
    if (call.name === "createTask") return reconcileCreateTaskDate(call, now, timezone, execute);
    if (!["rescheduleTask", "rescheduleTasks"].includes(call.name)) return call;
    const phrase = call.args.deadline;
    if (typeof phrase !== "string" || !phrase.trim()) throw new AiProviderError("INVALID_OUTPUT", "The model omitted the requested deadline wording.", 502);
    let result: any;
    try {
      result = await execute({ name: "datetime.resolve.v1", arguments: { phrase: phrase.trim(), now, timezone } });
    } catch (error) {
      // Say which wording failed and what is understood, instead of the tool's terse message.
      if (error instanceof AiProviderError && error.code === "INVALID_INPUT") {
        throw new AiProviderError("INVALID_INPUT", `Tempo could not turn "${phrase.trim()}" into a date, so nothing was changed. ${error.message.replace(/^supported phrases are/, "It understands")}.`, 400);
      }
      throw error;
    }
    const resolved = result?.data;
    if (!result?.ok || typeof resolved?.iso !== "string" || !Number.isFinite(Date.parse(resolved.iso)) || typeof resolved?.interpretation !== "string" || typeof resolved?.confidence !== "number") {
      throw new AiProviderError("INVALID_OUTPUT", "The date resolver returned malformed output.", 502);
    }
    const { deadline: _phrase, ...args } = call.args;
    return { ...call, args: { ...args, newDueDate: resolved.iso } };
  }));
}

// A created task never keeps a date the model wrote. The model passes the user's
// deadline wording; the resolver turns it into a date, and wording it cannot resolve
// stays on the task as text instead of becoming a guessed date.
async function reconcileCreateTaskDate(call: AgentCall, now: string, timezone: string, execute: ToolExecutor): Promise<AgentCall> {
  const { dueDate: _modelDate, deadline, ...args } = call.args;
  const phrase = typeof deadline === "string" ? deadline.trim() : "";
  if (!phrase) return { ...call, args };
  try {
    const result = await execute({ name: "datetime.resolve.v1", arguments: { phrase, now, timezone } }) as any;
    const iso = result?.ok ? result?.data?.iso : undefined;
    if (typeof iso === "string" && Number.isFinite(Date.parse(iso))) return { ...call, args: { ...args, dueDate: iso } };
  } catch {
    // Fall through: keep the wording, set no date.
  }
  return { ...call, args: { ...args, deadline: phrase } };
}

function isAbsoluteDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}(?:[T ]|$)/.test(value) && Number.isFinite(Date.parse(value));
}

function timeMinutes(value: unknown): number | undefined {
  if (typeof value !== "string" || !/^\d{2}:\d{2}$/.test(value)) return undefined;
  const [hour, minute] = value.split(":").map(Number);
  if (hour > 23 || minute > 59) return undefined;
  return hour * 60 + minute;
}

const relativeDeadlinePattern = /\b(?:(?:today|tomorrow|this)\s+(?:morning|afternoon|evening|night)|today|tonight|tomorrow|(?:next\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?:\s+(?:morning|afternoon|evening))?|(?:in|within)\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|a|an)\s+(?:day|week|month|year)s?|(?:later\s+)?(?:this|next)\s+(?:week|month|year)|(?<=\b(?:on|the|by|to|until|before|for)\s)\d{1,2}(?:st|nd|rd|th)(?!\s+(?:of\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))|\d{1,2}(?:st|nd|rd|th)\s+(?:of\s+)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)|\d{1,2}\s+(?:of\s+)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?)\b/i;
// A clock time needs minutes or am/pm, so "2 groups" never reads as a time. Mirrors the date tool.
const clockTimePattern = /(?:\b(?:at|by|before|after|around|from)\s+)?\b(?:\d{1,2}(?::\d{2}\s*(?:am|pm)?|\s*(?:am|pm))(?![\w:])|(?:noon|midday|midnight)\b)/i;
const titleStopWords = new Set(["the", "and", "for", "with", "next", "this", "today", "tomorrow"]);

function sourceDeadline(title: string, sourceInput?: string): string | undefined {
  if (!sourceInput?.trim()) return undefined;
  const titleTokens = new Set((title.toLowerCase().match(/[a-z0-9]+/g) || []).filter((token) => token.length > 2 && !titleStopWords.has(token)));
  // Split into clauses, not sentences: "pay the bill by Friday, finish the report for
  // Monday morning" holds two deadlines, and each belongs to the clause that names its task.
  const candidates = sourceInput.split(/(?:[.!?;,]\s*|\n+|\s+(?:and|then)\s+)/i).filter((sentence) => relativeDeadlinePattern.test(sentence) || clockTimePattern.test(sentence));
  if (candidates.length === 0) return undefined;
  const best = candidates.map((sentence) => {
    const sentenceTokens = new Set(sentence.toLowerCase().match(/[a-z0-9]+/g) || []);
    const score = [...titleTokens].filter((token) => sentenceTokens.has(token)).length;
    return { sentence, score };
  }).sort((left, right) => right.score - left.score)[0];
  if (best.score === 0 && candidates.length > 1) return undefined;
  // Keep a clock time from the same clause: "tomorrow morning after 10:30" is not 9:00.
  const phrase = [best.sentence.match(relativeDeadlinePattern)?.[0], best.sentence.match(clockTimePattern)?.[0]].filter(Boolean).join(' ');
  return phrase || undefined;
}

function withoutTrailingDeadline(task: ParsedTask, phrase: string | undefined): ParsedTask {
  if (!phrase || !task.title.toLowerCase().endsWith(phrase.toLowerCase())) return task;
  const title = task.title.slice(0, -phrase.length).trim().replace(/[-,:]+$/, "").trim();
  return title ? { ...task, title } : task;
}

export async function reconcileTaskDeadlines(
  tasks: ParsedTask[],
  now: string,
  timezone: string,
  sourceInput?: string,
  execute: ToolExecutor = executeLocalTool,
): Promise<DeadlineReconciliation> {
  const warnings: string[] = [];
  let toolUnavailable = false;
  const reconciled = await Promise.all(tasks.map(async (task) => {
    const originalPhrase = sourceDeadline(task.title, sourceInput);
    const phrase = originalPhrase || task.deadline?.trim();
    const normalizedTask = withoutTrailingDeadline({ ...task, ...(originalPhrase ? { deadline: originalPhrase } : {}) }, originalPhrase);
    // With the user's text available, a date is kept only when that text names it: a date the
    // model wrote on its own (for example "noon" turned into 12:00 UTC) is dropped, not trusted.
    const modelWritten = sourceInput !== undefined && !originalPhrase && (!phrase || isAbsoluteDate(phrase)) && !(phrase && sourceInput.includes(phrase.slice(0, 10)));
    if (modelWritten) {
      const { dueDate: invented, ...withoutInvented } = normalizedTask;
      if (invented || phrase) warnings.push(`'${normalizedTask.title}' got a date your note does not say. It was left empty; set it yourself if needed.`);
      return phrase ? { ...withoutInvented, deadline: undefined } : withoutInvented;
    }
    if (!phrase) return normalizedTask;
    if (isAbsoluteDate(phrase)) return { ...normalizedTask, dueDate: phrase };
    try {
      const result = await execute({ name: "datetime.resolve.v1", arguments: { phrase, now, timezone } }) as any;
      const resolved = result?.data;
      if (!result?.ok || typeof resolved?.iso !== "string" || !Number.isFinite(Date.parse(resolved.iso)) || typeof resolved?.interpretation !== "string" || typeof resolved?.confidence !== "number") {
        throw new AiProviderError("INVALID_OUTPUT", "The date resolver returned malformed output.", 502);
      }
      return { ...normalizedTask, dueDate: resolved.iso };
    } catch (error) {
      // A date tool that is not running is one problem, not one problem per task.
      if (error instanceof AiProviderError && error.code === "CAPABILITY_UNAVAILABLE") toolUnavailable = true;
      else warnings.push(`Could not safely resolve '${phrase}' for '${normalizedTask.title}'. Review its deadline before confirming.`);
      const { dueDate: _unverified, ...withoutUnverifiedDate } = normalizedTask;
      return withoutUnverifiedDate;
    }
  }));
  if (toolUnavailable) warnings.unshift("The date tool is not running, so deadlines were kept as written and no dates were set. Start it with `npm run tools`, or set each date yourself.");
  return { tasks: reconciled, warnings };
}

export async function buildDeterministicSchedule(
  input: ScheduleRequest,
  options: ScheduleOptions = {},
  execute: ToolExecutor = executeLocalTool,
): Promise<DeterministicSchedule> {
  if (!Array.isArray(input.tasks) || input.tasks.length > 100) throw new AiProviderError("INVALID_INPUT", "tasks must be an array of at most 100 items.", 400);
  if (input.fixedCommitments !== undefined && (!Array.isArray(input.fixedCommitments) || input.fixedCommitments.length > 100)) throw new AiProviderError("INVALID_INPUT", "fixedCommitments must be an array of at most 100 items.", 400);
  const fixedCommitments = (input.fixedCommitments || []).map((commitment) => {
    const start = timeMinutes(commitment?.start);
    const end = timeMinutes(commitment?.end);
    if (!commitment || typeof commitment.id !== "string" || !commitment.id || typeof commitment.title !== "string" || !commitment.title.trim() || start === undefined || end === undefined || start >= end) {
      throw new AiProviderError("INVALID_INPUT", "Each fixed commitment needs an ID, title, and valid start/end times.", 400);
    }
    return { id: commitment.id, title: commitment.title.trim(), start: commitment.start, end: commitment.end, startMinute: start, endMinute: end };
  }).sort((left, right) => left.startMinute - right.startMinute);
  if (fixedCommitments.some((commitment, index) => index > 0 && commitment.startMinute < fixedCommitments[index - 1].endMinute)) throw new AiProviderError("INVALID_INPUT", "Fixed commitments cannot overlap each other.", 400);
  const tasks = input.tasks.map((task) => {
    if (!task || typeof task.id !== "string" || !task.id || typeof task.title !== "string" || !task.title.trim()) throw new AiProviderError("INVALID_INPUT", "Each task needs an ID and title.", 400);
    const estimates = Array.isArray(task.subtasks)
      ? task.subtasks.map((subtask: any) => typeof subtask?.estimatedMinutes === "number" ? subtask.estimatedMinutes : 0)
      : [];
    const estimatedMinutes = Math.max(5, Math.min(480, estimates.reduce((total, value) => total + value, 0) || 30));
    const nextSubtask = Array.isArray(task.subtasks)
      ? task.subtasks.find((subtask: any) => typeof subtask === "string" || (subtask && typeof subtask === "object" && subtask.completed !== true && typeof subtask.title === "string"))
      : undefined;
    const nextStep = typeof nextSubtask === "string"
      ? nextSubtask.trim()
      : nextSubtask && typeof nextSubtask === "object" && "title" in nextSubtask && typeof nextSubtask.title === "string"
        ? nextSubtask.title.trim()
        : undefined;
    return { id: task.id, title: task.title.trim(), urgency: task.urgency ?? 5, dueDate: task.dueDate, estimatedMinutes, nextStep };
  });
  const result = await execute({
    name: "schedule.build.v1",
    arguments: { tasks, fixedCommitments: fixedCommitments.map(({ id, title, start, end }) => ({ id, title, start, end })), startHour: options.startHour, startMinute: options.startMinute, endHour: options.endHour, breakMinutes: options.breakMinutes },
  }) as any;
  if (!result?.ok || !Array.isArray(result.data?.blocks) || !Array.isArray(result.data?.unscheduledTaskIds)) throw new AiProviderError("INVALID_OUTPUT", "The schedule builder returned malformed output.", 502);
  const inputById = new Map(tasks.map((task) => [task.id, task]));
  const seen = new Set<string>();
  let previousEnd = options.startMinute ?? (options.startHour ?? 9) * 60;
  const blocks = result.data.blocks.map((block: any) => {
    const task = inputById.get(block?.taskId);
    const start = timeMinutes(block?.start);
    const end = timeMinutes(block?.end);
    const overlapsCommitment = start !== undefined && end !== undefined && fixedCommitments.some((commitment) => start < commitment.endMinute && end > commitment.startMinute);
    if (!task || seen.has(task.id) || start === undefined || end === undefined || start < previousEnd || start >= end || end > (options.endHour ?? 17) * 60 || overlapsCommitment) {
      throw new AiProviderError("INVALID_OUTPUT", "The schedule builder returned an invalid block.", 502);
    }
    seen.add(task.id);
    previousEnd = end;
    const advice = task.nextStep ? `Start with: ${task.nextStep.replace(/[.!?]+$/, "")}.` : "Choose the next concrete step and work on it for this block.";
    return { timeFrame: `${block.start}–${block.end}`, taskId: task.id, taskTitle: task.title, advice };
  });
  const unscheduled = result.data.unscheduledTaskIds;
  if (!unscheduled.every((id: unknown) => typeof id === "string" && inputById.has(id) && !seen.has(id))) throw new AiProviderError("INVALID_OUTPUT", "The schedule builder returned invalid unscheduled task IDs.", 502);
  return {
    blocks,
    warnings: unscheduled.length > 0 ? [`${unscheduled.length} task${unscheduled.length === 1 ? "" : "s"} did not fit within the configured workday.`] : [],
    appliedFixedCommitmentIds: fixedCommitments.map((commitment) => commitment.id),
  };
}

export function currentMinuteInTimezone(now: Date, timezone: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
    const hour = Number(parts.find((part) => part.type === "hour")?.value);
    const minute = Number(parts.find((part) => part.type === "minute")?.value);
    if (!Number.isInteger(hour) || !Number.isInteger(minute)) throw new Error("invalid time parts");
    return Math.ceil((hour * 60 + minute) / 10) * 10;
  } catch {
    throw new AiProviderError("INVALID_INPUT", "The planner timezone is invalid.", 400);
  }
}
