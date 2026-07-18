import crypto from "node:crypto";
import { NextFunction, Request, Response, Router } from "express";

interface SharedTask { id: string; title: string; nextAction: string; priority: string; dueDate?: string; revision: number }
interface Outcome { id: string; idempotencyKey: string; type: string; externalId: string; occurredAt: string }

let revision = 0;
let tasks: SharedTask[] = [];
const outcomes = new Map<string, Outcome>();
const acknowledgedCommands = new Set<string>();

export function syncInteropTasks(input: unknown): void {
  if (!Array.isArray(input) || input.length > 500) throw new Error("tasks must be an array of at most 500 items");
  const next = input.map((value): SharedTask => {
    if (!value || typeof value !== "object") throw new Error("invalid task snapshot");
    const row = value as Record<string, unknown>;
    if (typeof row.id !== "string" || typeof row.title !== "string" || typeof row.nextAction !== "string") throw new Error("invalid task snapshot");
    return { id: `tempo:${row.id}`, title: row.title.slice(0, 500), nextAction: row.nextAction.slice(0, 500), priority: ["High", "Medium", "Low"].includes(String(row.priority)) ? String(row.priority) : "Medium", dueDate: typeof row.dueDate === "string" && Number.isFinite(Date.parse(row.dueDate)) ? row.dueDate : undefined, revision: revision + 1 };
  });
  revision += 1;
  tasks = next.map((task) => ({ ...task, revision }));
}

export function pendingInteropOutcomes(): Outcome[] {
  return [...outcomes.values()];
}

export function acknowledgeInteropOutcomes(keys: unknown): void {
  if (!Array.isArray(keys) || !keys.every((key) => typeof key === "string")) throw new Error("idempotencyKeys must be a string array");
  keys.forEach((key) => outcomes.delete(key));
}

function tokenGuard(req: Request, res: Response, next: NextFunction) {
  const configured = process.env.TEMPO_INTEGRATION_TOKEN;
  if (!configured) return res.status(503).json({ error: "Interoperability is disabled until TEMPO_INTEGRATION_TOKEN is configured." });
  const supplied = req.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  const suppliedBytes = Buffer.from(supplied);
  const configuredBytes = Buffer.from(configured);
  const valid = suppliedBytes.length === configuredBytes.length && crypto.timingSafeEqual(suppliedBytes, configuredBytes);
  if (!valid) return res.status(401).json({ error: "Invalid integration token." });
  next();
}

function validOutcome(value: any): value is Outcome {
  return value && typeof value.id === "string" && typeof value.idempotencyKey === "string" && value.type === "task.completed" && /^tempo:[^:]+/.test(value.externalId) && typeof value.occurredAt === "string" && Number.isFinite(Date.parse(value.occurredAt));
}

export function createInteropRouter(): Router {
  const router = Router();
  router.use(tokenGuard);
  router.get("/hello", (_req, res) => res.json({ protocol: "tempo-interop", version: 1, capabilities: ["tasks.read", "tasks.complete", "creative.snooze", "focus.start", "focus.stop", "focus.status"] }));
  router.get("/tasks", (_req, res) => res.json({ revision, tasks }));
  router.get("/commands", (req, res) => {
    const after = typeof req.query.after === "string" ? Number(Buffer.from(req.query.after, "base64url").toString("utf8")) : 0;
    if (!Number.isSafeInteger(after) || after < 0) return res.status(400).json({ error: "Invalid cursor." });
    const commands: unknown[] = [];
    res.json({ commands, cursor: Buffer.from(String(revision)).toString("base64url") });
  });
  router.post("/commands/ack", (req, res) => {
    const ids = req.body?.commandIds;
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string")) return res.status(400).json({ error: "commandIds must be a string array." });
    ids.forEach((id) => acknowledgedCommands.add(id));
    res.status(204).end();
  });
  router.post("/outcomes", (req, res) => {
    const list = req.body?.outcomes;
    if (!Array.isArray(list) || list.length > 100 || !list.every(validOutcome) || list.some((outcome: Outcome) => !tasks.some((task) => task.id === outcome.externalId))) return res.status(400).json({ error: "Invalid outcome or unknown task ID." });
    list.forEach((outcome: Outcome) => { if (!outcomes.has(outcome.idempotencyKey)) outcomes.set(outcome.idempotencyKey, outcome); });
    res.status(202).json({ accepted: list.length });
  });
  return router;
}
