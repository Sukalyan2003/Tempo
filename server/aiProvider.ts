export type Priority = "High" | "Medium" | "Low";

export interface ParsedTask {
  id?: string;
  title: string;
  priority: Priority;
  deadline?: string;
  dueDate?: string;
  urgency: number;
  subtasks: Subtask[];
}

export interface Subtask { title: string; estimatedMinutes: number }
export interface ScheduledBlock { timeFrame: string; taskId: string; taskTitle: string; advice: string }
export interface AgentCall { name: "createTask" | "rescheduleTask" | "rescheduleTasks" | "setPriority" | "completeTask" | "planDay" | "answer"; args: Record<string, unknown> }
export interface InferenceDiagnostic { model: string; modelDigest?: string; promptVersion: string; latencyMs: number; outcome: string }
export interface AiStatus { state: "available" | "degraded" | "unavailable"; provider: "ollama"; model: string; modelDigest?: string; visionModel: string; ollama: boolean; text: boolean; vision: boolean; tools: boolean; queue: { running: boolean; pending: number }; promptVersion: string; lastInference?: InferenceDiagnostic; detail?: string }
export interface ImageInput { data: string; mimeType: string }
export interface DraftRequest { task: string; action: string }
export interface BreakdownRequest { taskTitle: string; subtaskTitle: string }
export interface FixedCommitment { id: string; title: string; start: string; end: string }
export interface ScheduleRequest { tasks: Array<{ id: string; title: string; priority?: string; urgency?: number; dueDate?: string; subtasks?: unknown[] }>; fixedCommitments?: FixedCommitment[]; feasibleBlocks?: ScheduledBlock[] }
export interface AgentRequest { message: string; timezone?: string; tasks: Array<{ id: string; title: string; priority?: string; urgency?: number; dueDate?: string }> }

export interface AiProvider {
  status(): Promise<AiStatus>;
  parseTasks(input: string, signal?: AbortSignal): Promise<ParsedTask[]>;
  parseImage(input: ImageInput, context?: string, signal?: AbortSignal): Promise<ParsedTask[]>;
  createDraft(input: DraftRequest, signal?: AbortSignal): Promise<string>;
  breakDownTask(input: BreakdownRequest, signal?: AbortSignal): Promise<Subtask[]>;
  createSchedule(input: ScheduleRequest, signal?: AbortSignal): Promise<ScheduledBlock[]>;
  resolveAgentActions(input: AgentRequest, signal?: AbortSignal): Promise<AgentCall[]>;
}

export class AiProviderError extends Error {
  constructor(public code: "OLLAMA_UNAVAILABLE" | "MODEL_MISSING" | "TIMEOUT" | "CANCELLED" | "INVALID_OUTPUT" | "CAPABILITY_UNAVAILABLE" | "INVALID_INPUT", message: string, public statusCode = 503) {
    super(message);
  }
}

interface QueueJob<T> {
  signal?: AbortSignal;
  task: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
  cancelled: boolean;
}

export class InferenceQueue {
  private jobs: QueueJob<unknown>[] = [];
  private active = false;
  private current?: QueueJob<unknown>;

  state(): { running: boolean; pending: number } { return { running: this.active, pending: this.jobs.filter((job) => !job.cancelled).length }; }

  run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) return Promise.reject(new AiProviderError("CANCELLED", "The AI request was cancelled.", 499));
    return new Promise<T>((resolve, reject) => {
      const job: QueueJob<T> = { signal, task, resolve, reject, cancelled: false };
      const cancel = () => {
        if (this.current === job) return;
        job.cancelled = true;
        reject(new AiProviderError("CANCELLED", "The queued AI request was cancelled.", 499));
      };
      signal?.addEventListener("abort", cancel, { once: true });
      this.jobs.push(job as QueueJob<unknown>);
      this.drain();
    });
  }

  private drain(): void {
    if (this.active) return;
    const job = this.jobs.shift();
    if (!job) return;
    if (job.cancelled || job.signal?.aborted) { this.drain(); return; }
    this.active = true;
    this.current = job;
    job.task().then(job.resolve, job.reject).finally(() => { this.active = false; this.current = undefined; this.drain(); });
  }
}

const taskSchema = {
  type: "array", items: { type: "object", additionalProperties: false,
    properties: {
      title: { type: "string" }, priority: { type: "string", enum: ["High", "Medium", "Low"] },
      deadline: { type: "string", description: "Original deadline phrase copied verbatim from the input" }, dueDate: { type: "string", description: "ISO 8601 date only when the input supplied an absolute date" }, urgency: { type: "integer", minimum: 1, maximum: 10 },
      subtasks: { type: "array", items: { type: "object", additionalProperties: false, properties: { title: { type: "string" }, estimatedMinutes: { type: "integer", minimum: 1, maximum: 480 } }, required: ["title", "estimatedMinutes"] } }
    }, required: ["title", "priority", "urgency", "subtasks"]
  }
};

const subtaskSchema = taskSchema.items.properties.subtasks;
const scheduleSchema = { type: "array", items: { type: "object", additionalProperties: false, properties: { timeFrame: { type: "string" }, taskId: { type: "string" }, taskTitle: { type: "string" }, advice: { type: "string" } }, required: ["timeFrame", "taskId", "taskTitle", "advice"] } };

const SYSTEM = `You are Tempo, a calm local priority assistant. Reduce vague work to concrete next actions. Use only supplied facts. Never claim current web knowledge or invent links. Respect the requested JSON schema exactly. dueDate values must be valid ISO 8601 values; deadline may preserve the user's original relative phrase. Priorities must be High, Medium, or Low.`;
export const PROMPT_VERSION = "tempo-core-v2";

function text(value: unknown, name: string, max = 20_000): string {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new AiProviderError("INVALID_INPUT", `${name} must be a non-empty string under ${max} characters.`, 400);
  return value.trim();
}

function validDate(value: unknown): value is string { return typeof value === "string" && Number.isFinite(Date.parse(value)); }
function validateSubtasks(value: unknown): Subtask[] {
  if (!Array.isArray(value) || value.length > 20) throw new AiProviderError("INVALID_OUTPUT", "The model returned invalid subtasks.", 502);
  return value.map((item) => {
    const row = item as Record<string, unknown>;
    if (!row || typeof row.title !== "string" || !row.title.trim() || !Number.isInteger(row.estimatedMinutes) || Number(row.estimatedMinutes) < 1 || Number(row.estimatedMinutes) > 480) throw new AiProviderError("INVALID_OUTPUT", "The model returned a malformed subtask.", 502);
    return { title: row.title.trim(), estimatedMinutes: Number(row.estimatedMinutes) };
  });
}
function validateTasks(value: unknown): ParsedTask[] {
  if (!Array.isArray(value) || value.length > 30) throw new AiProviderError("INVALID_OUTPUT", "The model returned an invalid task list.", 502);
  return value.map((item) => {
    const row = item as Record<string, unknown>;
    if (!row || typeof row.title !== "string" || !row.title.trim() || !["High", "Medium", "Low"].includes(String(row.priority)) || !Number.isInteger(row.urgency) || Number(row.urgency) < 1 || Number(row.urgency) > 10) throw new AiProviderError("INVALID_OUTPUT", "The model returned a malformed task.", 502);
    const dueDate = typeof row.dueDate === "string" && row.dueDate.trim() ? row.dueDate.trim() : undefined;
    if (dueDate !== undefined && !validDate(dueDate)) throw new AiProviderError("INVALID_OUTPUT", "The model returned an invalid due date.", 502);
    return { title: row.title.trim(), priority: row.priority as Priority, deadline: typeof row.deadline === "string" && row.deadline.trim() ? row.deadline.trim() : undefined, dueDate, urgency: Number(row.urgency), subtasks: validateSubtasks(row.subtasks) };
  });
}

function validateSchedule(value: unknown, expected: ScheduledBlock[]): ScheduledBlock[] {
  if (!Array.isArray(value) || value.length !== expected.length) throw new AiProviderError("INVALID_OUTPUT", "The model changed the deterministic schedule.", 502);
  return value.map((item, index) => {
    const row = item as Record<string, unknown>;
    const block = expected[index];
    if (!row || row.timeFrame !== block.timeFrame || row.taskId !== block.taskId || row.taskTitle !== block.taskTitle || typeof row.advice !== "string" || !row.advice.trim()) {
      throw new AiProviderError("INVALID_OUTPUT", "The model changed or malformed a deterministic schedule block.", 502);
    }
    return { ...block, advice: row.advice.trim() };
  });
}

export class OllamaAiProvider implements AiProvider {
  private baseUrl = process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";
  private model = process.env.OLLAMA_TEXT_MODEL?.trim() || "";
  private visionModel = process.env.OLLAMA_VISION_MODEL?.trim() || "";
  private timeout = Number(process.env.OLLAMA_TIMEOUT_MS || 120_000);
  private keepAlive = process.env.OLLAMA_KEEP_ALIVE || "10m";
  private contextLength = Number(process.env.OLLAMA_CONTEXT_LENGTH || 4096);
  private inferenceQueue = new InferenceQueue();
  private lastInference?: InferenceDiagnostic;

  constructor() {
    const url = new URL(this.baseUrl);
    if (!["127.0.0.1", "localhost", "::1"].includes(url.hostname)) throw new Error("OLLAMA_BASE_URL must be loopback in offline mode.");
  }

  private async request(path: string, init?: RequestInit, externalSignal?: AbortSignal): Promise<any> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeout);
    const cancel = () => controller.abort();
    externalSignal?.addEventListener("abort", cancel, { once: true });
    try {
      const response = await fetch(`${this.baseUrl}${path}`, { ...init, signal: controller.signal });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = String(body?.error || `Ollama returned ${response.status}`);
        if (response.status === 404 || /model.*not found/i.test(message)) throw new AiProviderError("MODEL_MISSING", message);
        throw new AiProviderError("OLLAMA_UNAVAILABLE", message);
      }
      return body;
    } catch (error) {
      if (error instanceof AiProviderError) throw error;
      if ((error as Error).name === "AbortError") {
        if (externalSignal?.aborted) throw new AiProviderError("CANCELLED", "The AI request was cancelled.", 499);
        throw new AiProviderError("TIMEOUT", `Ollama did not respond within ${this.timeout}ms.`, 504);
      }
      throw new AiProviderError("OLLAMA_UNAVAILABLE", "Ollama is not running on the configured loopback address.");
    } finally { clearTimeout(timer); externalSignal?.removeEventListener("abort", cancel); }
  }

  private async installed(): Promise<Map<string, string | undefined>> {
    const data = await this.request("/api/tags");
    const models = new Map<string, string | undefined>();
    for (const item of data.models || []) {
      if (typeof item?.name === "string") models.set(item.name, typeof item.digest === "string" ? item.digest : undefined);
      if (typeof item?.model === "string") models.set(item.model, typeof item.digest === "string" ? item.digest : undefined);
    }
    return models;
  }

  async status(): Promise<AiStatus> {
    try {
      const models = await this.installed();
      const capabilities = new Map<string, string[]>();
      for (const name of models.keys()) {
        const info = await this.request("/api/show", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: name }) });
        capabilities.set(name, Array.isArray(info.capabilities) ? info.capabilities : []);
      }
      const supports = (name: string, capability: string) => capabilities.get(name)?.includes(capability) === true;
      const model = this.model || [...models.keys()].sort().find(name => supports(name, "completion")) || "";
      const visionModel = this.visionModel || (supports(model, "vision") ? model : [...models.keys()].sort().find(name => supports(name, "vision") && supports(name, "completion")) || "");
      const hasText = supports(model, "completion");
      const hasVision = supports(visionModel, "vision") && supports(visionModel, "completion");
      return { state: hasText ? (hasVision ? "available" : "degraded") : "unavailable", provider: "ollama", model, modelDigest: models.get(model), visionModel, ollama: true, text: hasText, vision: hasVision, tools: hasText && supports(model, "tools"), queue: this.inferenceQueue.state(), promptVersion: PROMPT_VERSION, lastInference: this.lastInference, detail: hasText ? (hasVision ? "Text and optional vision are ready." : "Text is ready. Select an installed model with image support to enable image extraction.") : "No compatible text model is available. Install a chat model in Ollama, or select an installed model in the local configuration." };
    } catch (error) {
      return { state: "unavailable", provider: "ollama", model: this.model, visionModel: this.visionModel, ollama: false, text: false, vision: false, tools: false, queue: this.inferenceQueue.state(), promptVersion: PROMPT_VERSION, lastInference: this.lastInference, detail: (error as Error).message };
    }
  }

  private async textModel(requireTools = false): Promise<string> {
    const status = await this.status();
    if (!status.ollama) throw new AiProviderError("OLLAMA_UNAVAILABLE", status.detail || "Start the local model service.");
    if (!status.text) throw new AiProviderError("MODEL_MISSING", status.detail!);
    if (requireTools && !status.tools) throw new AiProviderError("CAPABILITY_UNAVAILABLE", "Select an installed chat model with tool support to use task commands.");
    return status.model;
  }

  private async inference(model: string, payload: Record<string, unknown>, signal?: AbortSignal): Promise<any> {
    const started = Date.now();
    let digest: string | undefined;
    try {
      const body = await this.inferenceQueue.run(async () => {
        const installed = await this.installed();
        if (!installed.has(model)) throw new AiProviderError("MODEL_MISSING", "The selected model is unavailable. Install a compatible model or select an installed one in the local configuration.");
        digest = installed.get(model);
        return this.request("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }, signal);
      }, signal);
      this.recordDiagnostic(model, digest, Date.now() - started, "ok");
      return body;
    } catch (error) {
      this.recordDiagnostic(model, digest, Date.now() - started, error instanceof AiProviderError ? error.code : "INTERNAL_ERROR");
      throw error;
    }
  }

  private recordDiagnostic(model: string, modelDigest: string | undefined, latencyMs: number, outcome: string): void {
    this.lastInference = { model, modelDigest, promptVersion: PROMPT_VERSION, latencyMs, outcome };
    console.info(JSON.stringify({ event: "tempo.inference", ...this.lastInference }));
  }

  private async chat(prompt: string, format?: object, model?: string, images?: string[], signal?: AbortSignal): Promise<any> {
    model = model || await this.textModel();
    const body = await this.inference(model, { model, stream: false, format, think: false, keep_alive: this.keepAlive, options: { num_ctx: this.contextLength, temperature: 0.2 }, messages: [{ role: "system", content: SYSTEM }, { role: "user", content: prompt, ...(images ? { images } : {}) }] }, signal);
    if (typeof body?.message?.content !== "string") throw new AiProviderError("INVALID_OUTPUT", "Ollama returned no message content.", 502);
    return body.message.content;
  }

  private async structured<T>(prompt: string, schema: object, validate: (value: unknown) => T, model?: string, images?: string[], signal?: AbortSignal): Promise<T> {
    let correction = "";
    let lastError: AiProviderError | undefined;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const raw = await this.chat(`${prompt}${correction}`, schema, model, images, signal);
      try {
        let parsed: unknown;
        try { parsed = JSON.parse(raw); } catch { throw new AiProviderError("INVALID_OUTPUT", "Ollama returned malformed JSON.", 502); }
        return validate(parsed);
      } catch (error) {
        if (!(error instanceof AiProviderError) || error.code !== "INVALID_OUTPUT") throw error;
        lastError = error;
        correction = `\nThe previous response was rejected: ${error.message} Return corrected JSON only; do not add commentary.`;
      }
    }
    throw lastError || new AiProviderError("INVALID_OUTPUT", "Ollama failed to return valid structured output.", 502);
  }

  async parseTasks(input: string, signal?: AbortSignal): Promise<ParsedTask[]> {
    return this.structured(`Current time: ${new Date().toISOString()}\nExtract tasks from this brain dump. Copy relative deadline wording verbatim into deadline and omit dueDate for relative dates; deterministic code will resolve it.\n${text(input, "prompt")}`, taskSchema, validateTasks, undefined, undefined, signal);
  }
  async parseImage(input: ImageInput, context?: string, signal?: AbortSignal): Promise<ParsedTask[]> {
    if (!["image/jpeg", "image/png", "image/webp"].includes(input.mimeType)) throw new AiProviderError("INVALID_INPUT", "Only JPEG, PNG, and WebP images are supported. PDFs require the document capability pack.", 415);
    if (typeof input.data !== "string" || !/^[A-Za-z0-9+/=]+$/.test(input.data) || Buffer.byteLength(input.data, "base64") > 8 * 1024 * 1024) throw new AiProviderError("INVALID_INPUT", "Image payload is malformed or exceeds 8 MB.", 413);
    const status = await this.status();
    if (!status.vision) throw new AiProviderError("CAPABILITY_UNAVAILABLE", "Image extraction needs an installed model with image support. Text features remain available with a compatible chat model.");
    return this.structured(`Current time: ${new Date().toISOString()}\n${context || "Extract actionable tasks from this image."}`, taskSchema, validateTasks, status.visionModel, [input.data], signal);
  }
  async createDraft(input: DraftRequest, signal?: AbortSignal): Promise<string> {
    return this.chat(`Task: ${text(input.task, "task")}\nRequested action: ${text(input.action, "action")}\nCreate the useful first artifact. Return readable Markdown only, never JSON. Do not add or change task metadata such as priority, deadline, due date, or status. Do not invent current facts, links, or citations.`, undefined, undefined, undefined, signal);
  }
  async breakDownTask(input: BreakdownRequest, signal?: AbortSignal): Promise<Subtask[]> {
    return this.structured(`Task: ${text(input.taskTitle, "taskTitle")}\nSubtask: ${text(input.subtaskTitle, "subtaskTitle")}\nReturn 2-4 smaller concrete steps.`, subtaskSchema, validateSubtasks, undefined, undefined, signal);
  }
  async createSchedule(input: ScheduleRequest, signal?: AbortSignal): Promise<ScheduledBlock[]> {
    if (!Array.isArray(input.tasks) || input.tasks.length > 100) throw new AiProviderError("INVALID_INPUT", "tasks must be an array of at most 100 items.", 400);
    if (!Array.isArray(input.feasibleBlocks)) throw new AiProviderError("INVALID_INPUT", "A deterministic feasible schedule is required before explanation.", 400);
    return this.structured(
      `The deterministic scheduler produced these blocks: ${JSON.stringify(input.feasibleBlocks)}\nReturn the same blocks in the same order and add one concise, useful advice sentence to each. Do not change times, task IDs, or titles.`,
      scheduleSchema,
      (value) => validateSchedule(value, input.feasibleBlocks!),
      undefined,
      undefined,
      signal,
    );
  }
  async resolveAgentActions(input: AgentRequest, signal?: AbortSignal): Promise<AgentCall[]> {
    if (!Array.isArray(input.tasks) || input.tasks.length > 100) throw new AiProviderError("INVALID_INPUT", "tasks must be an array of at most 100 items.", 400);
    const tools = [
      { type: "function", function: { name: "createTask", description: "Create a task; if the user gave a deadline, copy the user's deadline wording into deadline and do not compute a date", parameters: { type: "object", properties: { title: { type: "string" }, priority: { type: "string", enum: ["High", "Medium", "Low"] }, deadline: { type: "string" }, urgency: { type: "integer", minimum: 1, maximum: 10 } }, required: ["title"] } } },
      { type: "function", function: { name: "rescheduleTask", description: "Reschedule an existing task; copy the user's deadline wording into deadline", parameters: { type: "object", properties: { taskId: { type: "string" }, deadline: { type: "string" } }, required: ["taskId", "deadline"] } } },
      { type: "function", function: { name: "rescheduleTasks", description: "Reschedule multiple existing tasks to the same deadline in one approval-gated proposal; copy the user's deadline wording into deadline", parameters: { type: "object", properties: { taskIds: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 100, uniqueItems: true }, deadline: { type: "string" } }, required: ["taskIds", "deadline"] } } },
      { type: "function", function: { name: "setPriority", description: "Change priority", parameters: { type: "object", properties: { taskId: { type: "string" }, priority: { type: "string", enum: ["High", "Medium", "Low"] } }, required: ["taskId", "priority"] } } },
      { type: "function", function: { name: "completeTask", description: "Complete a task", parameters: { type: "object", properties: { taskId: { type: "string" } }, required: ["taskId"] } } },
      { type: "function", function: { name: "planDay", description: "Open the day planner", parameters: { type: "object", properties: {} } } },
      { type: "function", function: { name: "answer", description: "Answer or ask for clarification", parameters: { type: "object", properties: { message: { type: "string" } }, required: ["message"] } } }
    ];
    const model = await this.textModel(true);
    const ids = new Set(input.tasks.map((task) => task.id));
    const allowed = new Set(tools.map((tool) => tool.function.name));
    const timezone = typeof input.timezone === "string" && input.timezone.length <= 100 ? input.timezone : "UTC";
    const basePrompt = `Current time: ${new Date().toISOString()}\nTimezone: ${timezone}\nTasks: ${JSON.stringify(input.tasks)}\nRequest: ${text(input.message, "message")}`;
    let correction = "";
    let lastError: AiProviderError | undefined;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const body = await this.inference(model, { model, stream: false, think: false, keep_alive: this.keepAlive, options: { num_ctx: this.contextLength, temperature: 0.1 }, tools, messages: [{ role: "system", content: `${SYSTEM}\nUse at most three relevant tools. For a requested mutation, emit the appropriate mutation tool now; do not ask whether to proceed because Tempo's UI provides the approval step. Mutations are proposals and will require user approval. If an answer accompanies a mutation, clearly say that the change is proposed and has not happened yet. When one request changes the same deadline for multiple existing tasks, use rescheduleTasks. Never create a summary or meta-task instead of updating the referenced existing tasks unless the user explicitly asks for a new task.` }, { role: "user", content: `${basePrompt}${correction}` }] }, signal);
      const rawCalls = body?.message?.tool_calls || (body?.message?.content ? [{ function: { name: "answer", arguments: { message: body.message.content } } }] : []);
      try {
        if (!Array.isArray(rawCalls) || rawCalls.length > 3) throw new AiProviderError("INVALID_OUTPUT", "The model returned more than three tool calls.", 502);
        return rawCalls.map((call: any) => {
          const name = call?.function?.name;
          let args = call?.function?.arguments;
          if (typeof args === "string") {
            try { args = JSON.parse(args); } catch { throw new AiProviderError("INVALID_OUTPUT", "The model returned malformed tool arguments.", 502); }
          }
          if (!allowed.has(name) || !args || typeof args !== "object" || Array.isArray(args)) throw new AiProviderError("INVALID_OUTPUT", "The model proposed an unsupported tool.", 502);
          if (["rescheduleTask", "setPriority", "completeTask"].includes(name) && !ids.has(args.taskId)) throw new AiProviderError("INVALID_OUTPUT", "The model referenced an unknown task.", 502);
          if (name === "rescheduleTasks") {
            if (!Array.isArray(args.taskIds) || args.taskIds.length < 1 || args.taskIds.length > 100 || args.taskIds.some((id: unknown) => typeof id !== "string") || new Set(args.taskIds).size !== args.taskIds.length) throw new AiProviderError("INVALID_OUTPUT", "The model proposed an invalid bulk task selection.", 502);
            if (args.taskIds.some((id: string) => !ids.has(id))) throw new AiProviderError("INVALID_OUTPUT", "The model referenced an unknown task.", 502);
          }
          if (name === "setPriority" && !["High", "Medium", "Low"].includes(args.priority)) throw new AiProviderError("INVALID_OUTPUT", "The model proposed an invalid priority.", 502);
          if (name === "createTask" && (typeof args.title !== "string" || !args.title.trim() || (args.deadline !== undefined && (typeof args.deadline !== "string" || args.deadline.length > 200)))) throw new AiProviderError("INVALID_OUTPUT", "The model proposed an invalid new task.", 502);
          if (["rescheduleTask", "rescheduleTasks"].includes(name) && (typeof args.deadline !== "string" || !args.deadline.trim() || args.deadline.length > 200)) throw new AiProviderError("INVALID_OUTPUT", "The model proposed an invalid deadline phrase.", 502);
          return { name, args } as AgentCall;
        });
      } catch (error) {
        if (!(error instanceof AiProviderError) || error.code !== "INVALID_OUTPUT") throw error;
        lastError = error;
        correction = `\nThe previous tool response was rejected: ${error.message} Return a corrected response with at most three total tool calls.`;
      }
    }
    throw lastError || new AiProviderError("INVALID_OUTPUT", "The model failed to return valid tool calls.", 502);
  }
}
