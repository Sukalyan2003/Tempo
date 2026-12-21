# Tempo project model

> **Workbench feature freeze since 5 November 2026 (owner decision).** Open findings from the 13 November
> plan audit that concern this project: E4, E5 and E6 (freeze deadlock, localStorage without export, roadmap sections 3-5 duplicating sibling apps) and doc fix D5. They are proposals awaiting an owner
> decision, recorded in `../NEXT_SESSION_CONTEXT.md` section 0 (D and E). Read them before planning work here.
> Suite rerun 14 November 2026: 59 Vitest tests in 18 files, 6 Python tool tests and `tsc --noEmit` passed (older counts below are historical).

## One chat, 16 November 2026 (uncommitted; owner request)

Owner: "There should be only one integrated chatbox. No popups for different results... All AI stuff that opens
a popup instead of changing state anywhere, those should work alongside the same chat window. The buttons which
change state etc, should work as it is, but all buttons should be organized around the chatbox."

- `src/components/TempoChat.tsx` replaces the Ask Tempo box, the Brain Dump box, the daily-brief popup and the
  task-guide popup. The thread holds: extracted tasks with the review step, answers, proposed changes with
  Approve/Reject, the daily brief, task guides with "Save draft to task", and errors. It is kept in browser
  storage (`tempo_chat`, last 60 messages; backups include it).
- `src/chatRouting.ts` decides without a model whether a message is new tasks or a question/change: a question
  form or a board command goes to the assistant; verbs such as "cancel" or "finish" go there only when the message
  names a task already on the board. Under each message the reading is shown with a one-click "send the other way".
- Around the chat: Daily brief, Plan my day (runs the deterministic planner), image, voice, Send. Buttons that
  change state directly (complete, snooze, focus, habits, planner, backup) stay where they were.
- Fixed while testing it live: "tomorrow evening", "this afternoon" and similar now resolve; a change whose
  wording cannot become a date says which wording failed and what is understood; machine timestamps copied by the
  model into answers and briefs are shown as readable local times.
- Checks: 90 Vitest and 9 Python tests, type check, build; one live browser run with the local model (note to three
  reviewed tasks, a question, a change proposal, the daily brief), no page errors.
- Removed: `AgentChat.tsx`, `BrainDump.tsx`, `DailyBrief.tsx`, `ActionModal.tsx` and their tests.

## Deadline fixes, 15 November 2026 (uncommitted)

Found by recording demos of Tempo with the live model; the owner ruled that bug fixes are not stopped by
the freeze.

- **Each task gets its own deadline.** `sourceDeadline` in `server/deterministic.ts` matched whole
  sentences, so "pay the bill by Friday, finish the report for Monday morning, and buy groceries tonight"
  gave all three tasks "Friday". It now splits on commas, "and" and "then" as well.
- **Dates resolve again on this machine.** The browser sends the timezone as "Asia/Calcutta"; this system's
  Python has only "Asia/Kolkata", so every lookup failed with "now or timezone is invalid" and every task
  showed "Could not safely resolve". `tools/tempo_tools/service.py` now maps the old names browsers still
  report.
- **"tonight"** resolves to 9 pm today and is refused once that has passed.
- **One clear message** when the date tool is not running, instead of one misleading warning per task.
- Checks: 80 Vitest and 8 Python tests, type check and build pass. Live run with the local model, the
  date tool and the built app: Friday 20 Nov 5 pm, Monday 16 Nov 9 am, tonight 9 pm, no warnings.
- Not checked: other legacy timezone names in a browser; notes whose clauses share one deadline in ways
  the split gets wrong ("email Sam and Priya by Friday" still resolves, but was not tried live).
- Dates need both processes running: `npm run tools` and the server.
- Same day, from the owner's review of the demo videos: the daily planner's Auto-plan / Regenerate button
  wrapped or overflowed its card, because the header went side by side at screen widths where the planner
  still sits in the 320-pixel side column. It now sits under the title, full width
  (`src/components/DailyPlanner.tsx`). Checked in a browser at 1440 wide: nothing in the side column sticks
  out or is clipped. The owner said the UI "looks a bit off" more generally; only this instance was named.

## Pre-trial fixes, 14 November 2026 (uncommitted)

The owner delegated findings E4-E5; three changes were made so daily use is safe to start. [C] checked by test or live run on 14 November.

- **Review before adding.** Brain-dump and image extraction no longer insert tasks directly. `TaskPreview` lists the extracted tasks; the user can untick, edit title, priority and due date, then add them together. Discard stores nothing and the typed text stays in the box until tasks are added. [C]
- **Backup.** A Backup card exports every `tempo_*` browser-storage key to a JSON file and imports one back after a confirmation; import replaces all Tempo data and rejects files that are not Tempo backups (`src/backup.ts`). Tempo still has no server-side store, so the exported file is the only copy outside the browser profile. [C]
- **Agent-created task dates.** `createTask` takes the user's deadline wording instead of a model-written date; the server resolves it deterministically, discards any model date and keeps unresolved wording as text. Prompt version is now `tempo-core-v2`. [C]
- **Checks:** 77 Vitest tests in 21 files, 6 Python tool tests, `tsc --noEmit` and `npm run build` passed. A headless-browser run against the built app (parse response stubbed, no model call) covered preview, discard, confirm, export, import and a rejected bad file with no page errors.
- **Not checked:** extraction with the live model after the change, and the agent's use of the new `deadline` argument with the live model (only stubbed responses were tested).
- **Known limits:** the parser's warnings appear both in the review step and as a toast; the review step does not ask clarifying questions; the built `dist/` must be rebuilt (`npm run build`) after pulling these changes if Tempo is started with `npm start`.

## Model/review follow-up, 3 November 2026

Capability discovery replaces hardcoded Qwen defaults. Generic model prompts; explicit pins preserved, 4096 default context, unload after inference. 59 tests, tsc and build passed. Live model checks await shared provisioning. See the parent `SHARED_MODEL_SETUP.md` for hardware selection and current setup.


## Owner-confirmed next scope and review runtime — 3 November 2026

Compact editable extraction preview, questions only for important missing or
ambiguous details, then batch-add tasks: confirmed next milestone, not delivered.
Retain tasks (including completed tasks), chats and action history until explicit
deletion, with chat clearing separate and no automatic expiry. Current browser
localStorage is not a backup; audit deletion controls in the next milestone.
Google Calendar stays deferred. ROADMAP.md now requires a separate consolidation/
code-cleanup checkpoint after **every** major milestone.

Review app on 3000 and deterministic Python tools on 8765 are running. Root/client
HTTP 200; synthetic schedule HTTP 200, one block, no warnings. Existing Node
runtime and `.env` were reused; tools use system Python/stdlib with the same local
token privately loaded, no additional venv or package install. Ollama has zero
models, so current review is `docs/OWNER_WALKTHROUGH.md`, not full AI extraction.
No new product-code change or full-suite rerun for this startup/docs checkpoint.

## Current bounded maintenance — 3 November 2026

Both text and image brain-dump handlers formerly displayed only `warnings[0]`.
They now keep every nonblank string warning in order, in one notification with
line breaks. Notification IDs now use `crypto.randomUUID()` instead of the
millisecond clock, preventing one dismissal from removing another simultaneous
notification. No task insertion/approval, retention or calendar behavior changed.

Focused synthetic regression suite: **4 passed in 31.51 s**. `npm run lint` and
`npm run build` passed. Full suite: **56 passed across 18 files in 44.07 s**.
Live model extraction is unqualified; no weights were downloaded. The larger
brain-dump clarification flow still awaits owner scope/retention decisions.

Setup issue found during verification: tracked lockfile omitted optional platform
records, so `npm ci` rejected it. The repair adds 98 missing entries, changes no
existing package entry/version or manifest, and clean installation then succeeded
(341 packages). Persistent `node_modules` is now present. Details/tests:
`TESTING.md` extraction-warning checkpoint. Older creation-time statements below
about missing dependencies and tests not run are historical, not current status.

Created 2026-10-26 (Claude, documentation only) at baseline `4677c5e` (2026-08-09, branch `main`, 51 commits on all refs). Dirty tree: one status line, `?? LICENSE` (untracked proprietary "all rights reserved" notice, byte-identical to the RAG repo's untracked LICENSE; README already links to it). Preserved untouched. Only this file was added. Tags: [C] confirmed from code/output with file:line or command, [I] inferred, [U] unknown.

## Architecture
Local-first single-user web app: React 19 SPA (Vite, Tailwind) served by an Express process that is the policy layer, plus an optional authenticated loopback Python service for deterministic tools, and a local Ollama model. [C] `server.ts:31-110`, `README.md` "Architecture".
- Node binds `127.0.0.1` only and rejects a non-loopback `OLLAMA_BASE_URL` at construction. [C] `server.ts:109`, `server/aiProvider.ts:144-147`
- Python service: stdlib `ThreadingHTTPServer` on `127.0.0.1:8765`, Bearer-token auth, allowlisted tool registry (no shell, no eval). [C] `tools/tempo_tools/service.py:12-15,171-176,199-200,236-239`
- All user data (tasks, habits, drafts, plans, focus, brief cache, agent logs) lives in browser `localStorage`. No server DB. [C] `src/App.tsx:22-36`, `src/hooks/useLocalStorage.ts`
- One inference at a time reaches Ollama (`InferenceQueue`), for 4 GB VRAM. [C] `server/aiProvider.ts:49-80`

## Data flow
- Brain dump: textarea -> `POST /api/ai/parse` -> Ollama `/api/chat` with JSON schema (`format`) -> local validation, up to 2 correction retries -> `reconcileTaskDeadlines` (match original relative wording in source text; absolute ISO kept; else `datetime.resolve.v1`; unresolvable -> drop `dueDate` + warning) -> JSON to UI -> **appended straight to `tempo_tasks`** (no preview). [C] `server.ts:40-48`, `aiProvider.ts:223-243`, `deterministic.ts:78-106`, `App.tsx:194-203`
- Image: same as above via vision model with `keep_alive: 0`; JPEG/PNG/WebP, 8 MB cap. [C] `aiProvider.ts:218,244-250`
- Ask Tempo (agent): message + task list -> Ollama tool calls (7 tools, max 3 calls, unknown IDs rejected, 2 retries) -> reschedule phrases resolved by Python -> UI shows pending mutations -> user approves -> `applyAgentActions` reducer. [C] `aiProvider.ts:269-315`, `deterministic.ts:24-42`, `AgentChat.tsx:20-77`, `agentReducer.ts`
- Plan day: tasks + fixed commitments -> Node validation -> `schedule.build.v1` (urgency desc, dueDate asc, greedy fit around commitments, breaks) -> Node re-validates every block (no overlap, inside window, known IDs) -> blocks + overflow warning; advice text is deterministic ("Start with: <next subtask>"). [C] `server.ts:64-75`, `deterministic.ts:108-168`, `service.py:79-144`
- Draft/breakdown/brief: Ollama free text or schema-checked subtasks; brief is explicit, cancellable, cached per day. [C] `aiProvider.ts:251-256`, `src/dailyBrief.ts`

## Important modules
- `server.ts` routes, request abort -> AbortSignal, error mapping, 404 for unknown `/api`. [C]
- `server/aiProvider.ts` Ollama boundary: schemas, validators, retries, queue, status/diagnostics (model, digest, prompt version, latency; no prompt content). [C] `:212-215`
- `server/deterministic.ts` date reconciliation, schedule mapping/validation, timezone minute. [C]
- `server/toolService.ts` Node-side tool policy: registry with risk classes; non-`local-compute` tools need `approved: true`; 3 s timeout. [C] `:4-9,42-49`
- `tools/tempo_tools/service.py` date resolver, scheduler, file read/write prototypes (root-scoped, approval flag, no overwrite). [C]
- `src/App.tsx` (630 lines) state hub, escalation/lingering logic, notifications; `components/` UI; `agentReducer.ts`, `taskDates.ts`, `generatedContent.ts` (render JSON-shaped model output as Markdown). [C]

## Key decisions and why
- Local Ollama instead of cloud: June history used `@google/genai` with a Gemini fallback chain and "depleted credit" handling; `b202735` (2026-07-18) added the Ollama provider and removed `@google/genai`. [C] `git show 8101f22`, `git show b202735 -- package.json`. Why: cost/privacy/offline [I], consistent with workbench zero-spend policy.
- Model proposes, deterministic code decides: dates and schedules come from code, the model only extracts structure. Why: small models produce plausible but wrong date arithmetic ("in two weeks"). [C] `docs/ARCHITECTURE.md` "Brain-dump reconciliation", `TESTING.md:132`
- Schema-constrained output + local validation + max 2 retries rather than trusting `format`. [C] `aiProvider.ts:223-239`
- Serialized inference queue for a GTX 1650 4 GB. [C] `aiProvider.ts:49-80`; hardware from workbench §3.
- Python as a separate typed-tool process with token auth instead of in-Node logic. Why: room for PDF/OCR/Whisper packs later [I from `service.py:178-182` PLANNED list].
- Browser localStorage, no backend DB: single-user MVP, no sync. Tradeoff: data is per-browser and unbacked. [C] README "Scope and limitations"
- Snapback interop deferred and its OpenAPI contract removed. [C] `c85b328`; empty `contracts/` dir remains on disk [C] `ls contracts`

## External dependencies
Node >=20.12: express 4, react 19, vite 6, tailwind 4, react-markdown, lucide-react; dev: vitest 4, testing-library, jsdom, tsx, esbuild, typescript 5.8. [C] `package.json`. Python >=3.11 stdlib only, uv for venv. [C] `tools/pyproject.toml`. Ollama models `qwen3:4b-instruct` (text), optional `qwen3-vl:2b-instruct-q4_K_M`. [C] `aiProvider.ts:137-138`. CI: GitHub Actions, Node 22 + Python 3.11, artifact upload. [C] `.github/workflows/ci.yml`

## Known hacks / technical debt
- `provider.createSchedule` (model explanation of blocks, with strict same-blocks validator) is implemented but **never called** by any route; README/ARCHITECTURE sequence diagram still shows "Node->>Model: Explain immutable blocks". [C] `grep createSchedule` -> only `aiProvider.ts:31,257`; `server.ts:64-75`
- Frontend reads `data.citations` that the server never returns (dead code). [C] `App.tsx:205,230`; `server.ts:46,55`
- Only the first parse warning is toasted; others are dropped. [C] `App.tsx:204,229`
- `eval/golden-v1.json` (13 cases) is not loaded by any test or script. [C] `grep -rl golden src tools/tests scripts` -> empty
- Relative-phrase pattern in Node accepts "in two weeks", "next month" etc. that Python cannot resolve -> warning path by design. [C] `deterministic.ts:55` vs `service.py:61-75`
- Resolver treats "friday" and "next friday" identically; `confidence` (0.75-1.0) is type-checked but never shown or used. [C] `service.py:67-75`, `deterministic.ts:36,95`
- Scheduler sorts by `dueDate` as a string; mixed timezone offsets could misorder [I] `service.py:116`. Default `endHour` 17 in Python/Node fallbacks vs 23 from `server.ts`. [C] `service.py:84`, `deterministic.ts:153`, `server.ts:69`
- `App.tsx` is a 630-line state hub with `any` in reducers. [C]

## Failure modes
- Status "unavailable" / every AI call 503 -> Ollama not running or model not pulled -> `GET /api/ai/status`, `aiProvider.ts:173-191` -> start Ollama, `ollama pull qwen3:4b-instruct`.
- Dates never set + warning toast -> Python tools service not running or token mismatch (401 -> CAPABILITY_UNAVAILABLE) -> `toolService.ts:12-35`, `.env` `TEMPO_TOOLS_TOKEN` -> `npm run setup:local`, `npm run tools`.
- "Plan day" fails entirely -> same Python dependency (no fallback scheduler) -> `deterministic.ts:140-144` -> start tools.
- 502 INVALID_OUTPUT -> model returned invalid JSON/tool calls three times -> `aiProvider.ts:226-238,287-314` -> retry, smaller input; check diagnostic `tempo.inference` log line.
- 504 TIMEOUT -> model cold start/VRAM pressure beyond 120 s -> `OLLAMA_TIMEOUT_MS` -> raise timeout or warm model.
- Requests appear stuck -> queued behind one long inference -> status `queue.pending` -> cancel from UI (aborted request leaves queue). [C] `aiProvider.ts:56-79`
- Clock phrase "at 5pm" after 17:00 -> typed failure "already passed today" -> `service.py:58-59` -> say "tomorrow 5pm".
- Data loss -> cleared browser storage/different browser; no export or backup [C] README limits.

## Unresolved questions
- Should brain-dump/image parse go through a confirmation preview, as README promises? (handover §6 asks to investigate this path) [C gap, decision pending]
- Which calendar provider, if any; is external write ever in scope? [U] handover §6
- Should resolver confidence or "friday" vs "next friday" ambiguity trigger clarification? [U]
- Is the unused model-explained schedule meant to return or be deleted? [U]
- Live-model quality on real brain dumps: no recorded eval run. [U]

## Major bugs encountered
(From commit messages, CHANGELOG "Fixed", and touched tests. Diagnosis text is from commit/changelog wording; no separate experiment notes exist.)
1. Model turned relative wording into ISO dates that bypassed validation -> small model did date arithmetic itself -> prompt keeps verbatim phrase, Node re-derives phrase from the original input and resolves it in Python (`2c95f8d`, `6ae787b`) -> CHANGELOG Fixed #1 -> **regression: `src/test/deterministic.test.ts`**.
2. Empty optional date strings rejected as invalid -> model emits `""` -> normalize to undefined (`1064b7a`) -> **`src/test/aiProvider.test.ts`**.
3. Work silently omitted from the day -> scheduler dropped overflow -> report `unscheduledTaskIds` and warning (`ad48d86`) -> **`deterministic.test.ts`, `tools/tests/test_service.py::test_schedule_does_not_overfill_day`**.
4. Raw JSON shown to users (brief, drafts, answers) -> model returned JSON-shaped text -> Markdown formatting layer (`7ec439a`, `e1a7051`) -> **`src/test/dailyBrief.test.ts`, `generatedContent.test.ts`, `AgentChat.test.tsx`**.
5. Agent answer hidden while a mutation awaited approval (`84a90f6`) -> **`AgentChat.test.tsx`, `aiProvider.test.ts`**.
6. Invalid agent tool output failed hard; meta-task invented instead of bulk reschedule -> retries + `rescheduleTasks` tool (`2d866e6`, `debe7eb`) -> **`aiProvider.test.ts`, `agentReducer.test.ts`, `AgentChat.test.tsx`**.
7. Rescheduled cards showed stale deadline wording (`ea4ba3b`) -> **`src/test/taskDates.test.ts`, `agentReducer.test.ts`**.
8. Plans started at 09:00 regardless of now, capped at 17:00 -> start at next 10-min slot; env-configurable 09-23 (`55f9607`, `105385c`, `32637cd`) -> **`deterministic.test.ts`, `test_service.py::test_schedule_starts_at_supplied_current_time`**; `105385c` itself has no test (config/env only).
9. Work placed inside fixed commitments; stale saved plans ignored new commitments (`fdd4504`, `723e0b0`) -> **`test_service.py::test_schedule_moves_work_outside_fixed_commitments`, `src/test/DailyPlanner.test.tsx`**.
10. Commitment controls clipped in narrow sidebar (`14c7fda`) -> **none** (CSS only).
All regression claims are file-level from `git show --stat`; the Vitest suite was not run in this session (see below).

## Things to understand for an interview
1. What: turns a free-text brain dump into tasks, deadlines and a feasible day plan, locally. [C]
2. Components: React UI, Express policy layer, inference queue + Ollama, Python deterministic tools, localStorage. [C]
3. Data flow: see Data flow; key idea is model output -> validation -> deterministic reconciliation. [C]
4. Why these technologies: Ollama for zero-spend local inference after Gemini credits [C history, I motive]; Python stdlib for small typed tools; localStorage for zero-backend MVP. [I]
5. Hardest problems: reliable structured output from a 4B model; date semantics/timezones; deterministic scheduling around commitments; one-GPU concurrency; consent boundaries for mutations. [I from fix history]
6. What went wrong: see Major bugs 1-9. 7. Diagnosis: owner-reported UI friction converted into tests per fix (handover §6 list). [C commits, I process]
8. Tradeoffs: bounded phrase set (refuse rather than guess); no DB; Python required for dates/schedules; serialized inference (latency for safety).
9. Change today: add a confirmation/clarification preview to brain-dump insertion; wire or delete `createSchedule`; run `eval/golden-v1.json` against a live model; persist/export data.
Explain from memory: schema-constrained generation + validate + bounded retry; "model proposes, code decides"; queue/cancellation; risk classes + per-call approval; why unsupported phrases drop the date. Look up: exact regexes, env var names, route list.

## Reproduce from a clean checkout
Requires Node >=20.12, Python 3.11, uv, Ollama with `qwen3:4b-instruct` (vision optional).
`npm ci` ; `cd tools && uv sync --locked && cd ..` ; `npm run setup:local` (writes ignored `.env` with random token) ; terminal A `npm run tools` ; terminal B `npm run dev` -> http://127.0.0.1:3000. Checks: `npm run lint`, `npm test`, `npm run build`, `PYTHONPATH=tools python3 -m unittest discover tools/tests -v`. [C] README, `package.json`
Actually run this session (read-only, no bytecode written):
`cd tools && PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=. .venv/bin/python -B -m unittest discover tests -v` -> **Ran 6 tests in 0.003s, OK**; `git status --short` unchanged afterwards (`?? LICENSE`). [C]
Not run: Vitest/tsc/build (52 `it/test` cases counted by grep) because `node_modules/` is absent and `npm ci` would install into the repo; nothing touching Ollama. CI status on GitHub not checked (no network). [C]

## Danger zones
- Brain-dump and image parse paths (`App.tsx:194-232`): README and ROADMAP claim confirmation before mutation, code inserts directly. "Tests pass" does not cover this; only reading the path or using the UI does.
- Agent `createTask.dueDate` goes from model to task after approval **without** the date resolver (only reschedule calls are reconciled). [C] `deterministic.ts:31`, `aiProvider.ts:272`, `agentReducer.ts:6-16`
- `deterministic.ts` / `service.py` date and timezone logic: DST, past times, weekday wrap; unit tests use fixed instants only.
- Automatic escalation `useEffect` mutates task urgency and fires notifications without confirmation (`App.tsx:60-116`); intended, but changes user data silently.
- File tools (`file.read.v1`, `file.write-draft.v1`) exist in Python and in the Node registry; only the `approved` flag guards them, and `/api/tools/execute` accepts `approved: true` from any loopback caller. [C] `toolService.ts:42-49`. Product UI does not expose them [C ARCHITECTURE.md].
- Model output in prompts: task titles from earlier model output are fed back into agent prompts (prompt-injection surface is local-only). [I]

Shared provisioning completed: existing Ollama upgraded to 0.40.14; exactly Qwen3.5 4B Q4_K_M + Qwen3 Embedding 0.6B installed. Live synthetic JSON/tools/vision/embedding probes passed; measured allocation uses CPU offload. See parent SHARED_MODEL_SETUP.md and verification JSON. No task-specific fact-check or editorial-quality qualification is implied.

Owner manual review follow-up: layout/AGY latency/shared-model residency fixes implemented. General model keep-alive now10m; RAG CPU embeddings avoid GPU eviction; empty streams retry once and fail visibly. Tempo header/main aligned at1440px, no390px overflow. News AGY synthetic request24.57s, capped45s with process-group cleanup and progress feedback; full suite275passed. RAG61passed; Tempo59+tsc/build passed before final configuration-only keep-alive setting. Current queue replaces old reviews.
