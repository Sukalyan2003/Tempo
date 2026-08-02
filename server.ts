import express, { NextFunction, Request, Response } from "express";
import { existsSync } from "node:fs";
import path from "path";
import { createServer as createViteServer } from "vite";
import { AiProviderError, OllamaAiProvider } from "./server/aiProvider.js";
import { buildDeterministicSchedule, currentMinuteInTimezone, reconcileAgentActionDates, reconcileTaskDeadlines } from "./server/deterministic.js";
import { executeLocalTool, localToolStatus } from "./server/toolService.js";

const envPath = path.join(process.cwd(), ".env");
if (existsSync(envPath)) process.loadEnvFile(envPath);

const provider = new OllamaAiProvider();

function requireObject(req: Request): Record<string, any> {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) throw new AiProviderError("INVALID_INPUT", "A JSON object body is required.", 400);
  return req.body;
}

function requestSignal(req: Request): AbortSignal {
  const controller = new AbortController();
  req.once("aborted", () => controller.abort());
  return controller.signal;
}

function workdayHour(value: unknown, environmentValue: string | undefined, fallback: number, name: string, maximum: number): number {
  const hour = Number(value ?? environmentValue ?? fallback);
  if (!Number.isInteger(hour) || hour < 0 || hour > maximum) throw new AiProviderError("INVALID_INPUT", `${name} must be a whole hour between 0 and ${maximum}.`, 400);
  return hour;
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT || 3000);
  app.disable("x-powered-by");
  app.use(express.json({ limit: "12mb" }));

  app.get("/api/ai/status", async (_req, res, next) => {
    try { res.json({ ...(await provider.status()), localTools: await localToolStatus() }); } catch (error) { next(error); }
  });
  app.post("/api/ai/parse", async (req, res, next) => {
    try {
      const body = requireObject(req);
      const parsed = await provider.parseTasks(body.prompt, requestSignal(req));
      const timezone = typeof body.timezone === "string" && body.timezone.length <= 100 ? body.timezone : process.env.TEMPO_TIMEZONE || "UTC";
      const reconciled = await reconcileTaskDeadlines(parsed, new Date().toISOString(), timezone, body.prompt);
      res.json({ result: reconciled.tasks, warnings: reconciled.warnings });
    } catch (error) { next(error); }
  });
  app.post("/api/ai/parse-image", async (req, res, next) => {
    try {
      const body = requireObject(req);
      const parsed = await provider.parseImage({ data: body.image?.data, mimeType: body.image?.mimeType }, body.context, requestSignal(req));
      const timezone = typeof body.timezone === "string" && body.timezone.length <= 100 ? body.timezone : process.env.TEMPO_TIMEZONE || "UTC";
      const reconciled = await reconcileTaskDeadlines(parsed, new Date().toISOString(), timezone);
      res.json({ result: reconciled.tasks, warnings: reconciled.warnings });
    } catch (error) { next(error); }
  });
  app.post("/api/ai/execute", async (req, res, next) => {
    try { res.json({ result: await provider.createDraft(requireObject(req) as any, requestSignal(req)) }); } catch (error) { next(error); }
  });
  app.post("/api/ai/breakdown", async (req, res, next) => {
    try { res.json({ result: await provider.breakDownTask(requireObject(req) as any, requestSignal(req)) }); } catch (error) { next(error); }
  });
  app.post("/api/ai/schedule", async (req, res, next) => {
    try {
      const body = requireObject(req);
      const timezone = typeof body.timezone === "string" && body.timezone.length <= 100 ? body.timezone : process.env.TEMPO_TIMEZONE || "UTC";
      const startHour = workdayHour(body.startHour, process.env.TEMPO_WORKDAY_START_HOUR, 9, "startHour", 23);
      const endHour = workdayHour(body.endHour, process.env.TEMPO_WORKDAY_END_HOUR, 23, "endHour", 24);
      if (startHour >= endHour) throw new AiProviderError("INVALID_INPUT", "The workday start must be earlier than its end.", 400);
      const startMinute = Math.min(endHour * 60, Math.max(startHour * 60, currentMinuteInTimezone(new Date(), timezone)));
      const schedule = await buildDeterministicSchedule(body as any, { startHour, startMinute, endHour, breakMinutes: body.breakMinutes });
      res.json({ result: schedule.blocks, warnings: schedule.warnings, appliedFixedCommitmentIds: schedule.appliedFixedCommitmentIds });
    } catch (error) { next(error); }
  });
  app.post("/api/ai/agent", async (req, res, next) => {
    try {
      const body = requireObject(req);
      const calls = await provider.resolveAgentActions(body as any, requestSignal(req));
      const timezone = typeof body.timezone === "string" && body.timezone.length <= 100 ? body.timezone : process.env.TEMPO_TIMEZONE || "UTC";
      res.json({ calls: await reconcileAgentActionDates(calls, new Date().toISOString(), timezone) });
    } catch (error) { next(error); }
  });
  app.get("/api/tools/capabilities", async (_req, res, next) => {
    try { res.json(await localToolStatus()); } catch (error) { next(error); }
  });
  app.post("/api/tools/execute", async (req, res, next) => {
    try { res.json(await executeLocalTool(requireObject(req))); } catch (error) { next(error); }
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof AiProviderError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
    if (error instanceof SyntaxError) return res.status(400).json({ error: "Malformed JSON request.", code: "INVALID_INPUT" });
    console.error(error);
    res.status(500).json({ error: "Unexpected local server error.", code: "INTERNAL_ERROR" });
  });

  app.use("/api", (_req, res) => res.status(404).json({ error: "Unknown API route.", code: "NOT_FOUND" }));

  if (process.env.npm_lifecycle_event === "dev") {
    const vite = await createViteServer({ server: { middlewareMode: true, host: "127.0.0.1", hmr: { host: "127.0.0.1" } }, appType: "spa" });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => res.sendFile(path.join(distPath, "index.html")));
  }

  app.listen(port, "127.0.0.1", () => console.log(`Tempo is available at http://127.0.0.1:${port}`));
}

startServer().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
