# Tempo

Tempo is a local-first priority assistant. Tasks, habits, schedules, drafts, focus history, and deadline escalation remain browser-local. AI features use Ollama on loopback; there are no cloud-model fallbacks or API keys.

## Run offline

Prerequisites: Node.js 20+ and [Ollama](https://ollama.com/).

```bash
ollama pull qwen3:4b-instruct
npm ci
npm run dev
```

Tempo listens only on `127.0.0.1:3000`. Configuration defaults are documented in `.env.example`. The optional vision model is `qwen3-vl:2b-instruct-q4_K_M`; text features continue working when it is absent.

```bash
ollama pull qwen3-vl:2b-instruct-q4_K_M
```

The capability panel reports what is available, degraded, or unavailable. Offline mode does not provide current facts, web citations, arbitrary file access, or external actions.

## Optional local tools

The Python service is separate from the core and has no runtime dependencies. It exposes deterministic date/schedule helpers and explicitly approved, root-scoped file operations.

```bash
cd tools
uv sync --locked
TEMPO_TOOLS_TOKEN="$(openssl rand -hex 32)" \
TEMPO_FILE_ROOTS="/an/explicit/root" \
uv run tempo-tools
```

It binds to `127.0.0.1:8765` and exposes `GET /health`, `GET /v1/capabilities`, and `POST /v1/tools/execute`. Start Tempo with the same `TEMPO_TOOLS_TOKEN`; its Node policy layer proxies registered calls at `/api/tools/*` and requires explicit per-call approval for sensitive reads and writes. PDF extraction, OCR, and local Whisper are listed as unavailable until their optional backends are installed; Tempo never pretends they ran.

## Snapback interoperability

Set a random `TEMPO_INTEGRATION_TOKEN` in the process environment to enable the versioned loopback API. Send it only in the `Authorization: Bearer …` header. The token is never accepted in URLs or logged.

The v1 endpoints are:

- `GET /api/interop/v1/hello`
- `GET /api/interop/v1/tasks`
- `GET /api/interop/v1/commands?after=<cursor>`
- `POST /api/interop/v1/commands/ack`
- `POST /api/interop/v1/outcomes`

Only tasks individually opted into “Share next action with Snapback” appear in snapshots. The authoritative contract is [contracts/tempo-interop-v1.openapi.yaml](contracts/tempo-interop-v1.openapi.yaml). `/v1` permits additive optional fields; breaking changes require `/v2`.

## Checks

For automated checks and step-by-step manual exploration of every implemented layer, see [TESTING.md](TESTING.md).

```bash
npm test
npm run lint
npm run build
PYTHONPATH=tools python -m unittest discover tools/tests
```
