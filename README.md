# Tempo

[![CI](https://github.com/Sukalyan2003/Tempo/actions/workflows/ci.yml/badge.svg)](https://github.com/Sukalyan2003/Tempo/actions/workflows/ci.yml)

Tempo is a local-first AI priority assistant that turns an unstructured brain dump into confirmed tasks, verified deadlines, feasible daily schedules, drafts, and focused work sessions. It runs against Ollama on loopback and keeps personal productivity data in the browser.

**Status:** standalone portfolio MVP · **Version:** 0.1.0 · **Runtime:** local-only by default

## Why Tempo exists

Ordinary task lists still make the user classify, estimate, schedule, and start every item. Tempo reduces that setup cost while keeping consequential changes behind confirmation:

```mermaid
flowchart LR
    A[Brain dump] --> B[Local structured extraction]
    B --> C[Deterministic date reconciliation]
    C --> D{User confirms?}
    D -- No --> E[Discard proposal]
    D -- Yes --> F[Browser-local tasks]
    F --> G[Feasible daily schedule]
    F --> H[Draft or breakdown]
    F --> I[Focus session]
```

## MVP capabilities

- Brain-dump parsing with JSON-schema-constrained Ollama output.
- Local validation of priorities, urgency, dates, subtasks, task IDs, and agent proposals.
- At most two structured-output correction retries.
- Deterministic relative-date reconciliation through a narrow Python tool.
- Deterministic capacity scheduling with estimates, working hours, breaks, and browser-local fixed commitments.
- Human confirmation before task mutations, including a review step before extracted tasks are added.
- JSON backup export and import of all browser-stored data.
- One chat for everything the model does: notes become tasks to review, questions are answered, changes are proposed for approval, and the daily brief and task guides appear in the same thread. A deterministic router (`src/chatRouting.ts`) decides whether a message is new tasks or a question, and each message can be sent the other way.
- On-demand, cached daily briefs, in the chat.
- Draft generation and recursive subtask breakdown.
- Deadline escalation, lingering-task resurfacing, snooze, and dismiss controls.
- Focus timers, habit streaks, insights, browser notifications, and local persistence.
- Honest capability reporting for missing models and unimplemented features.
- Serialized inference for limited VRAM with privacy-safe model diagnostics.

## Architecture

```mermaid
flowchart TB
    U[React UI] -->|/api/ai and /api/tools| N[Express policy and orchestration]
    N --> Q[Single-inference queue]
    Q --> O[Ollama on 127.0.0.1:11434]
    N -->|authenticated loopback| P[Optional Python capability service]
    P --> DT[Date resolver]
    P --> DS[Schedule builder]
    P --> FT[Scoped file tools]
    U --> LS[(Browser localStorage)]

    classDef boundary fill:#eef2ff,stroke:#4f46e5,color:#111827;
    class N,Q boundary;
```

The Node process owns consent, validation, orchestration, model communication, and safe error mapping. Python exposes only registered typed operations, never arbitrary Python, shell, or unrestricted filesystem execution. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the detailed request, scheduling, queue, security, and data-ownership diagrams.

## Quick start

For the already-started owner review, use [the current walkthrough](docs/OWNER_WALKTHROUGH.md).
It identifies the model-free checks and the pending confirmation-preview gap.
The installation commands below are for an explicitly requested fresh setup.

### Prerequisites

- Node.js 20 or newer
- Python 3.11 or newer
- [Ollama](https://ollama.com/)
- [uv](https://docs.astral.sh/uv/) for the optional deterministic tool service

Install the model and locked dependencies, then generate an ignored local `.env` with a random loopback token:

```bash
ollama list  # reuse a compatible installed chat model; no fixed model is required
npm ci
cd tools && uv sync --locked && cd ..
npm run setup:local
```

Start the deterministic tool service in terminal A:

```bash
npm run tools
```

Start Tempo in terminal B. It loads the same root `.env` automatically:

```bash
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000).

The text-only core can run without Python, but verified relative dates and deterministic schedules will correctly report that their capability is unavailable.

### Optional vision

```bash
ollama list  # optional: choose an installed multimodal model
```

Tempo discovers completion, tool and vision capabilities through Ollama `/api/show`, without model-name heuristics. A single multimodal model can serve text and images. An explicit missing model pin never silently falls back. JPEG, PNG, and WebP inputs are resized to a 1280-pixel maximum edge, limited to 8 MB, and processed with a ten-minute keep-alive so switching between local apps avoids immediate model reloads. Text features remain available without this model.

## Request flow

```mermaid
sequenceDiagram
    actor User
    participant UI as Tempo UI
    participant Node as Node policy layer
    participant Ollama
    participant Tools as Python tools

    User->>UI: Submit brain dump
    UI->>Node: POST /api/ai/parse
    Node->>Ollama: Schema-constrained extraction
    Ollama-->>Node: Proposed tasks
    Node->>Node: Validate structure and ranges
    Node->>Tools: Resolve original relative wording
    Tools-->>Node: Interpretation or typed failure
    Node-->>UI: Tasks plus warnings
    UI-->>User: Confirmation preview
    User->>UI: Confirm
    UI->>UI: Persist locally
```

## Configuration

All URLs are loopback-only in offline mode. Defaults live in [.env.example](.env.example).

| Variable | Default | Purpose |
|---|---|---|
| `OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | Local Ollama API. Non-loopback hosts are rejected. |
| `OLLAMA_TEXT_MODEL` | blank / auto-discovery | Optional exact text-model pin. |
| `OLLAMA_VISION_MODEL` | blank / auto-discovery | Optional image-model pin; otherwise reuse text model if vision-capable. |
| `OLLAMA_CONTEXT_LENGTH` | `4096` | Initial local context window; measure before increasing. |
| `OLLAMA_TIMEOUT_MS` | `120000` | Per-request timeout. |
| `TEMPO_TIMEZONE` | `UTC` | Deterministic date interpretation timezone. |
| `TEMPO_WORKDAY_START_HOUR` | `9` | Earliest hour a daily plan may begin; current local time still takes precedence. |
| `TEMPO_WORKDAY_END_HOUR` | `23` | Latest hour a daily plan may use. |
| `TEMPO_TOOLS_TOKEN` | unset | Shared secret for the optional loopback tool service. |
| `TEMPO_TOOLS_PORT` | `8765` | Tool-service loopback port. |
| `TEMPO_FILE_ROOTS` | unset | Explicit roots for future approved file workflows. |

## Verification

```bash
npm run lint
npm test
npm run build
PYTHONPATH=tools python3 -m unittest discover tools/tests -v
npm audit
git diff --check
```

[TESTING.md](TESTING.md) contains the complete manual exploration protocol, including deterministic dates, schedule overflow, model failures, vision lifecycle, tool-policy boundaries, browser-local behavior, and offline network checks.

## Continuous integration and delivery

Every push and pull request to `main` runs the gated GitHub Actions workflow in [.github/workflows/ci.yml](.github/workflows/ci.yml):

```mermaid
flowchart LR
    P[Push or pull request] --> I[Locked install]
    I --> S[Security audit]
    S --> T[Type-check and Vitest]
    T --> U[Python 3.11 tests]
    U --> B[Production build]
    B --> A[14-day local-runtime artifact]
```

The delivered artifact contains the compiled frontend/server bundle, locked Node manifest, environment template, and run documentation. Tempo intentionally has no public-host deployment step because its production profile depends on local Ollama and loopback-only services.

## Scope and limitations

| Area | MVP status |
|---|---|
| Local text workflows | Available |
| Deterministic dates and schedules | Available with the Python service; manual commitments are stored in the browser |
| Vision | Optional local model |
| Current web facts and citations | Not implemented |
| PDF, OCR, and local Whisper | Not implemented |
| Semantic memory and calendar connectors | Not implemented; manual availability does not sync with a calendar |
| External writes | Not exposed without a complete preview/consent workflow |
| Multi-device synchronization | Not implemented; strict loopback remains the default. Data lives in one browser profile; the JSON backup is the only copy outside it |
| Snapback interoperability | Design-only future work; no active runtime surface |

The complete implementation roadmap is tracked in [ROADMAP.md](ROADMAP.md). Snapback's deferred design and historical prototype recovery instructions are isolated in [docs/FUTURE_SNAPBACK.md](docs/FUTURE_SNAPBACK.md).

This project is source-available for inspection but is not open source. See [LICENSE](LICENSE); all rights are reserved.

## Repository map

```text
server.ts                 Express routes and loopback runtime
server/aiProvider.ts      Ollama boundary, validation, retries, queue, diagnostics
server/deterministic.ts   Date reconciliation and deterministic schedule mapping
server/toolService.ts     Node policy boundary for optional local tools
src/                      React UI, local persistence, and component tests
tools/                    Locked Python capability service and tests
eval/                     Versioned golden-case seed data
docs/                     Architecture and explicitly deferred designs
.github/workflows/        CI checks and verified build artifact delivery
```
