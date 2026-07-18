import { AiProviderError, ParsedTask, ScheduleRequest, ScheduledBlock } from "./aiProvider.js";
import { executeLocalTool } from "./toolService.js";

type ToolExecutor = typeof executeLocalTool;

interface DeadlineReconciliation {
  tasks: ParsedTask[];
  warnings: string[];
}

interface ScheduleOptions {
  startHour?: number;
  endHour?: number;
  breakMinutes?: number;
}

interface DeterministicSchedule {
  blocks: ScheduledBlock[];
  warnings: string[];
}

function isAbsoluteDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}(?:[T ]|$)/.test(value) && Number.isFinite(Date.parse(value));
}

export async function reconcileTaskDeadlines(
  tasks: ParsedTask[],
  now: string,
  timezone: string,
  execute: ToolExecutor = executeLocalTool,
): Promise<DeadlineReconciliation> {
  const warnings: string[] = [];
  const reconciled = await Promise.all(tasks.map(async (task) => {
    const phrase = task.deadline?.trim();
    if (!phrase) return task;
    if (isAbsoluteDate(phrase)) return { ...task, dueDate: phrase };
    try {
      const result = await execute({ name: "datetime.resolve.v1", arguments: { phrase, now, timezone } }) as any;
      const resolved = result?.data;
      if (!result?.ok || typeof resolved?.iso !== "string" || !Number.isFinite(Date.parse(resolved.iso)) || typeof resolved?.interpretation !== "string" || typeof resolved?.confidence !== "number") {
        throw new AiProviderError("INVALID_OUTPUT", "The date resolver returned malformed output.", 502);
      }
      return { ...task, dueDate: resolved.iso };
    } catch (error) {
      warnings.push(`Could not safely resolve '${phrase}' for '${task.title}'. Review its deadline before confirming.`);
      const { dueDate: _unverified, ...withoutUnverifiedDate } = task;
      return withoutUnverifiedDate;
    }
  }));
  return { tasks: reconciled, warnings };
}

export async function buildDeterministicSchedule(
  input: ScheduleRequest,
  options: ScheduleOptions = {},
  execute: ToolExecutor = executeLocalTool,
): Promise<DeterministicSchedule> {
  if (!Array.isArray(input.tasks) || input.tasks.length > 100) throw new AiProviderError("INVALID_INPUT", "tasks must be an array of at most 100 items.", 400);
  const tasks = input.tasks.map((task) => {
    if (!task || typeof task.id !== "string" || !task.id || typeof task.title !== "string" || !task.title.trim()) throw new AiProviderError("INVALID_INPUT", "Each task needs an ID and title.", 400);
    const estimates = Array.isArray(task.subtasks)
      ? task.subtasks.map((subtask: any) => typeof subtask?.estimatedMinutes === "number" ? subtask.estimatedMinutes : 0)
      : [];
    const estimatedMinutes = Math.max(5, Math.min(480, estimates.reduce((total, value) => total + value, 0) || 30));
    return { id: task.id, title: task.title.trim(), urgency: task.urgency ?? 5, dueDate: task.dueDate, estimatedMinutes };
  });
  const result = await execute({
    name: "schedule.build.v1",
    arguments: { tasks, startHour: options.startHour, endHour: options.endHour, breakMinutes: options.breakMinutes },
  }) as any;
  if (!result?.ok || !Array.isArray(result.data?.blocks) || !Array.isArray(result.data?.unscheduledTaskIds)) throw new AiProviderError("INVALID_OUTPUT", "The schedule builder returned malformed output.", 502);
  const inputById = new Map(tasks.map((task) => [task.id, task]));
  const seen = new Set<string>();
  const blocks = result.data.blocks.map((block: any) => {
    const task = inputById.get(block?.taskId);
    if (!task || seen.has(task.id) || typeof block.start !== "string" || typeof block.end !== "string" || !/^\d{2}:\d{2}$/.test(block.start) || !/^\d{2}:\d{2}$/.test(block.end)) {
      throw new AiProviderError("INVALID_OUTPUT", "The schedule builder returned an invalid block.", 502);
    }
    seen.add(task.id);
    return { timeFrame: `${block.start}–${block.end}`, taskId: task.id, taskTitle: task.title, advice: "Scheduled deterministically by urgency, deadline, and available time." };
  });
  const unscheduled = result.data.unscheduledTaskIds;
  if (!unscheduled.every((id: unknown) => typeof id === "string" && inputById.has(id) && !seen.has(id))) throw new AiProviderError("INVALID_OUTPUT", "The schedule builder returned invalid unscheduled task IDs.", 502);
  return { blocks, warnings: unscheduled.length > 0 ? [`${unscheduled.length} task${unscheduled.length === 1 ? "" : "s"} did not fit within the configured workday.`] : [] };
}
