import crypto from "node:crypto";
import { AiProviderError } from "./aiProvider.js";

const registered = new Map([
  ["datetime.resolve.v1", "local-compute"],
  ["schedule.build.v1", "local-compute"],
  ["file.read.v1", "sensitive-read"],
  ["file.write-draft.v1", "external-write"],
]);

function configuration() {
  const token = process.env.TEMPO_TOOLS_TOKEN;
  const port = Number(process.env.TEMPO_TOOLS_PORT || 8765);
  if (!token || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { token, baseUrl: `http://127.0.0.1:${port}` };
}

async function request(path: string, init?: RequestInit): Promise<any> {
  const config = configuration();
  if (!config) throw new AiProviderError("CAPABILITY_UNAVAILABLE", "The optional local tool service is not configured.");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch(`${config.baseUrl}${path}`, { ...init, signal: controller.signal, headers: { ...init?.headers, Authorization: `Bearer ${config.token}` } });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new AiProviderError(response.status === 401 ? "CAPABILITY_UNAVAILABLE" : "INVALID_INPUT", result.error?.message || result.error || "Local tool call failed.", response.status);
    return result;
  } catch (error) {
    if (error instanceof AiProviderError) throw error;
    throw new AiProviderError("CAPABILITY_UNAVAILABLE", "The optional local tool service is not running.");
  } finally { clearTimeout(timer); }
}

export async function localToolStatus(): Promise<{ available: boolean; tools: unknown[] }> {
  if (!configuration()) return { available: false, tools: [] };
  try {
    const result = await request("/v1/capabilities");
    return { available: true, tools: Array.isArray(result.tools) ? result.tools : [] };
  } catch { return { available: false, tools: [] }; }
}

export async function executeLocalTool(input: any): Promise<unknown> {
  if (!input || typeof input !== "object" || typeof input.name !== "string" || !input.arguments || typeof input.arguments !== "object") throw new AiProviderError("INVALID_INPUT", "A registered tool name and object arguments are required.", 400);
  const risk = registered.get(input.name);
  if (!risk) throw new AiProviderError("INVALID_INPUT", "Unsupported local tool.", 400);
  if (risk !== "local-compute" && input.approved !== true) throw new AiProviderError("INVALID_INPUT", "This tool requires explicit per-call approval.", 403);
  const call = { id: typeof input.id === "string" ? input.id : crypto.randomUUID(), name: input.name, arguments: { ...input.arguments, ...(risk !== "local-compute" ? { approved: true } : {}) } };
  return request("/v1/tools/execute", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(call) });
}
