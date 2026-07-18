import express, { NextFunction, Request, Response } from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { AiProviderError, OllamaAiProvider } from "./server/aiProvider.js";
import { buildDeterministicSchedule, reconcileTaskDeadlines } from "./server/deterministic.js";
import { acknowledgeInteropOutcomes, createInteropRouter, pendingInteropOutcomes, syncInteropTasks } from "./server/interop.js";
import { executeLocalTool, localToolStatus } from "./server/toolService.js";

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
      const schedule = await buildDeterministicSchedule(body as any, { startHour: body.startHour, endHour: body.endHour, breakMinutes: body.breakMinutes });
      try {
        const result = await provider.createSchedule({ ...(body as any), feasibleBlocks: schedule.blocks }, requestSignal(req));
        res.json({ result, warnings: schedule.warnings });
      } catch (error) {
        if (!(error instanceof AiProviderError) || !["OLLAMA_UNAVAILABLE", "MODEL_MISSING", "TIMEOUT", "INVALID_OUTPUT"].includes(error.code)) throw error;
        res.json({ result: schedule.blocks, warnings: [...schedule.warnings, "The deterministic schedule is ready, but the local model could not add explanations."] });
      }
    } catch (error) { next(error); }
  });
  app.post("/api/ai/agent", async (req, res, next) => {
    try { res.json({ calls: await provider.resolveAgentActions(requireObject(req) as any, requestSignal(req)) }); } catch (error) { next(error); }
  });
  app.get("/api/tools/capabilities", async (_req, res, next) => {
    try { res.json(await localToolStatus()); } catch (error) { next(error); }
  });
  app.post("/api/tools/execute", async (req, res, next) => {
    try { res.json(await executeLocalTool(requireObject(req))); } catch (error) { next(error); }
  });

  app.post("/api/internal/interop/tasks", (req, res, next) => {
    try {
      const origin = req.get("origin");
      if (origin && new URL(origin).hostname !== req.hostname) return res.status(403).json({ error: "Cross-origin task synchronization is forbidden." });
      syncInteropTasks(requireObject(req).tasks);
      res.status(204).end();
    } catch (error) { next(error); }
  });
  app.get("/api/internal/interop/outcomes", (_req, res) => res.json({ outcomes: pendingInteropOutcomes() }));
  app.post("/api/internal/interop/outcomes/ack", (req, res, next) => {
    try { acknowledgeInteropOutcomes(requireObject(req).idempotencyKeys); res.status(204).end(); } catch (error) { next(error); }
  });
  app.use("/api/interop/v1", createInteropRouter());

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof AiProviderError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
    if (error instanceof SyntaxError) return res.status(400).json({ error: "Malformed JSON request.", code: "INVALID_INPUT" });
    console.error(error);
    res.status(500).json({ error: "Unexpected local server error.", code: "INTERNAL_ERROR" });
  });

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
