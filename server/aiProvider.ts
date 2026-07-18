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
export interface AgentCall { name: "createTask" | "rescheduleTask" | "setPriority" | "completeTask" | "planDay" | "answer"; args: Record<string, unknown> }
export interface AiStatus { state: "available" | "degraded" | "unavailable"; provider: "ollama"; model: string; visionModel: string; ollama: boolean; text: boolean; vision: boolean; tools: boolean; detail?: string }
export interface ImageInput { data: string; mimeType: string }
export interface DraftRequest { task: string; action: string }
export interface BreakdownRequest { taskTitle: string; subtaskTitle: string }
export interface ScheduleRequest { tasks: Array<{ id: string; title: string; priority?: string; urgency?: number; dueDate?: string; subtasks?: unknown[] }>; feasibleBlocks?: ScheduledBlock[] }
export interface AgentRequest { message: string; tasks: Array<{ id: string; title: string; priority?: string; urgency?: number; dueDate?: string }> }

export interface AiProvider {
  status(): Promise<AiStatus>;
  parseTasks(input: string): Promise<ParsedTask[]>;
  parseImage(input: ImageInput, context?: string): Promise<ParsedTask[]>;
  createDraft(input: DraftRequest): Promise<string>;
  breakDownTask(input: BreakdownRequest): Promise<Subtask[]>;
  createSchedule(input: ScheduleRequest): Promise<ScheduledBlock[]>;
  resolveAgentActions(input: AgentRequest): Promise<AgentCall[]>;
}

export class AiProviderError extends Error {
  constructor(public code: "OLLAMA_UNAVAILABLE" | "MODEL_MISSING" | "TIMEOUT" | "INVALID_OUTPUT" | "CAPABILITY_UNAVAILABLE" | "INVALID_INPUT", message: string, public statusCode = 503) {
    super(message);
  }
}

const taskSchema = {
  type: "array", items: { type: "object", additionalProperties: false,
    properties: {
      title: { type: "string" }, priority: { type: "string", enum: ["High", "Medium", "Low"] },
      deadline: { type: "string" }, dueDate: { type: "string" }, urgency: { type: "integer", minimum: 1, maximum: 10 },
      subtasks: { type: "array", items: { type: "object", additionalProperties: false, properties: { title: { type: "string" }, estimatedMinutes: { type: "integer", minimum: 1, maximum: 480 } }, required: ["title", "estimatedMinutes"] } }
    }, required: ["title", "priority", "urgency", "subtasks"]
  }
};

const subtaskSchema = taskSchema.items.properties.subtasks;
const scheduleSchema = { type: "array", items: { type: "object", additionalProperties: false, properties: { timeFrame: { type: "string" }, taskId: { type: "string" }, taskTitle: { type: "string" }, advice: { type: "string" } }, required: ["timeFrame", "taskId", "taskTitle", "advice"] } };

const SYSTEM = `You are Tempo, a calm local priority assistant. Reduce vague work to concrete next actions. Use only supplied facts. Never claim current web knowledge or invent links. Respect the requested JSON schema exactly. Dates must be valid ISO 8601 values and priorities must be High, Medium, or Low.`;
export const PROMPT_VERSION = "tempo-core-v1";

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
    if (row.dueDate !== undefined && !validDate(row.dueDate)) throw new AiProviderError("INVALID_OUTPUT", "The model returned an invalid due date.", 502);
    return { title: row.title.trim(), priority: row.priority as Priority, deadline: typeof row.deadline === "string" ? row.deadline : undefined, dueDate: row.dueDate as string | undefined, urgency: Number(row.urgency), subtasks: validateSubtasks(row.subtasks) };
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
  private model = process.env.OLLAMA_TEXT_MODEL || "qwen3:4b-instruct";
  private visionModel = process.env.OLLAMA_VISION_MODEL || "qwen3-vl:2b-instruct-q4_K_M";
  private timeout = Number(process.env.OLLAMA_TIMEOUT_MS || 120_000);
  private contextLength = Number(process.env.OLLAMA_CONTEXT_LENGTH || 8192);

  constructor() {
    const url = new URL(this.baseUrl);
    if (!["127.0.0.1", "localhost", "::1"].includes(url.hostname)) throw new Error("OLLAMA_BASE_URL must be loopback in offline mode.");
  }

  private async request(path: string, init?: RequestInit): Promise<any> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeout);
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
      if ((error as Error).name === "AbortError") throw new AiProviderError("TIMEOUT", `Ollama did not respond within ${this.timeout}ms.`, 504);
      throw new AiProviderError("OLLAMA_UNAVAILABLE", "Ollama is not running on the configured loopback address.");
    } finally { clearTimeout(timer); }
  }

  private async installed(): Promise<Set<string>> {
    const data = await this.request("/api/tags");
    return new Set((data.models || []).flatMap((m: any) => [m.name, m.model]));
  }

  async status(): Promise<AiStatus> {
    try {
      const models = await this.installed();
      const hasText = models.has(this.model);
      const hasVision = models.has(this.visionModel);
      return { state: hasText ? (hasVision ? "available" : "degraded") : "unavailable", provider: "ollama", model: this.model, visionModel: this.visionModel, ollama: true, text: hasText, vision: hasVision, tools: hasText, detail: hasText ? (hasVision ? "Text and optional vision are ready." : `Text is ready. Install ${this.visionModel} to extract images.`) : `Install the configured text model: ${this.model}` };
    } catch (error) {
      return { state: "unavailable", provider: "ollama", model: this.model, visionModel: this.visionModel, ollama: false, text: false, vision: false, tools: false, detail: (error as Error).message };
    }
  }

  private async chat(prompt: string, format?: object, model = this.model, images?: string[]): Promise<any> {
    const installed = await this.installed();
    if (!installed.has(model)) throw new AiProviderError("MODEL_MISSING", `Ollama model '${model}' is not installed.`);
    const body = await this.request("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model, stream: false, format, keep_alive: model === this.visionModel ? 0 : "5m", options: { num_ctx: this.contextLength, temperature: 0.2 }, messages: [{ role: "system", content: SYSTEM }, { role: "user", content: prompt, ...(images ? { images } : {}) }] }) });
    if (typeof body?.message?.content !== "string") throw new AiProviderError("INVALID_OUTPUT", "Ollama returned no message content.", 502);
    return body.message.content;
  }

  private async structured<T>(prompt: string, schema: object, validate: (value: unknown) => T, model?: string, images?: string[]): Promise<T> {
    let correction = "";
    let lastError: AiProviderError | undefined;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const raw = await this.chat(`${prompt}${correction}`, schema, model, images);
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

  async parseTasks(input: string): Promise<ParsedTask[]> {
    return this.structured(`Current time: ${new Date().toISOString()}\nExtract tasks from this brain dump:\n${text(input, "prompt")}`, taskSchema, validateTasks);
  }
  async parseImage(input: ImageInput, context?: string): Promise<ParsedTask[]> {
    if (!["image/jpeg", "image/png", "image/webp"].includes(input.mimeType)) throw new AiProviderError("INVALID_INPUT", "Only JPEG, PNG, and WebP images are supported. PDFs require the document capability pack.", 415);
    if (typeof input.data !== "string" || !/^[A-Za-z0-9+/=]+$/.test(input.data) || Buffer.byteLength(input.data, "base64") > 8 * 1024 * 1024) throw new AiProviderError("INVALID_INPUT", "Image payload is malformed or exceeds 8 MB.", 413);
    const status = await this.status();
    if (!status.vision) throw new AiProviderError("CAPABILITY_UNAVAILABLE", `Image extraction is unavailable. Install ${this.visionModel}; text features still work.`);
    return this.structured(`Current time: ${new Date().toISOString()}\n${context || "Extract actionable tasks from this image."}`, taskSchema, validateTasks, this.visionModel, [input.data]);
  }
  async createDraft(input: DraftRequest): Promise<string> {
    return this.chat(`Task: ${text(input.task, "task")}\nRequested action: ${text(input.action, "action")}\nCreate the useful first artifact. Do not invent current facts, links, or citations.`);
  }
  async breakDownTask(input: BreakdownRequest): Promise<Subtask[]> {
    return this.structured(`Task: ${text(input.taskTitle, "taskTitle")}\nSubtask: ${text(input.subtaskTitle, "subtaskTitle")}\nReturn 2-4 smaller concrete steps.`, subtaskSchema, validateSubtasks);
  }
  async createSchedule(input: ScheduleRequest): Promise<ScheduledBlock[]> {
    if (!Array.isArray(input.tasks) || input.tasks.length > 100) throw new AiProviderError("INVALID_INPUT", "tasks must be an array of at most 100 items.", 400);
    if (!Array.isArray(input.feasibleBlocks)) throw new AiProviderError("INVALID_INPUT", "A deterministic feasible schedule is required before explanation.", 400);
    return this.structured(
      `The deterministic scheduler produced these blocks: ${JSON.stringify(input.feasibleBlocks)}\nReturn the same blocks in the same order and add one concise, useful advice sentence to each. Do not change times, task IDs, or titles.`,
      scheduleSchema,
      (value) => validateSchedule(value, input.feasibleBlocks!),
    );
  }
  async resolveAgentActions(input: AgentRequest): Promise<AgentCall[]> {
    if (!Array.isArray(input.tasks) || input.tasks.length > 100) throw new AiProviderError("INVALID_INPUT", "tasks must be an array of at most 100 items.", 400);
    const tools = [
      { type: "function", function: { name: "createTask", description: "Create a task", parameters: { type: "object", properties: { title: { type: "string" }, priority: { type: "string", enum: ["High", "Medium", "Low"] }, dueDate: { type: "string" }, urgency: { type: "integer", minimum: 1, maximum: 10 } }, required: ["title"] } } },
      { type: "function", function: { name: "rescheduleTask", description: "Reschedule an existing task", parameters: { type: "object", properties: { taskId: { type: "string" }, newDueDate: { type: "string" } }, required: ["taskId", "newDueDate"] } } },
      { type: "function", function: { name: "setPriority", description: "Change priority", parameters: { type: "object", properties: { taskId: { type: "string" }, priority: { type: "string", enum: ["High", "Medium", "Low"] } }, required: ["taskId", "priority"] } } },
      { type: "function", function: { name: "completeTask", description: "Complete a task", parameters: { type: "object", properties: { taskId: { type: "string" } }, required: ["taskId"] } } },
      { type: "function", function: { name: "planDay", description: "Open the day planner", parameters: { type: "object", properties: {} } } },
      { type: "function", function: { name: "answer", description: "Answer or ask for clarification", parameters: { type: "object", properties: { message: { type: "string" } }, required: ["message"] } } }
    ];
    const installed = await this.installed();
    if (!installed.has(this.model)) throw new AiProviderError("MODEL_MISSING", `Ollama model '${this.model}' is not installed.`);
    const body = await this.request("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: this.model, stream: false, keep_alive: "5m", options: { num_ctx: this.contextLength, temperature: 0.1 }, tools, messages: [{ role: "system", content: `${SYSTEM}\nUse at most three relevant tools. Mutations are proposals and will require user approval.` }, { role: "user", content: `Tasks: ${JSON.stringify(input.tasks)}\nRequest: ${text(input.message, "message")}` }] }) });
    const rawCalls = body?.message?.tool_calls || (body?.message?.content ? [{ function: { name: "answer", arguments: { message: body.message.content } } }] : []);
    if (!Array.isArray(rawCalls) || rawCalls.length > 3) throw new AiProviderError("INVALID_OUTPUT", "The model returned too many or invalid tool calls.", 502);
    const ids = new Set(input.tasks.map((task) => task.id));
    const allowed = new Set(tools.map((tool) => tool.function.name));
    return rawCalls.map((call: any) => {
      const name = call?.function?.name;
      const args = call?.function?.arguments;
      if (!allowed.has(name) || !args || typeof args !== "object") throw new AiProviderError("INVALID_OUTPUT", "The model proposed an unsupported tool.", 502);
      if (["rescheduleTask", "setPriority", "completeTask"].includes(name) && !ids.has(args.taskId)) throw new AiProviderError("INVALID_OUTPUT", "The model referenced an unknown task.", 502);
      if (name === "setPriority" && !["High", "Medium", "Low"].includes(args.priority)) throw new AiProviderError("INVALID_OUTPUT", "The model proposed an invalid priority.", 502);
      if (name === "rescheduleTask" && !validDate(args.newDueDate)) throw new AiProviderError("INVALID_OUTPUT", "The model proposed an invalid date.", 502);
      return { name, args } as AgentCall;
    });
  }
}
