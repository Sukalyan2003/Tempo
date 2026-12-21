# Tempo exploration and test guide

For the current owner session, start with [the short owner walkthrough](docs/OWNER_WALKTHROUGH.md).
It separates available model-free behavior from deferred AI checks and the
approved but unimplemented task-confirmation preview. Do not reinstall or pull
models just to follow that walkthrough.

This guide covers the behavior implemented so far. Run the automated suite first, then use the manual scenarios to understand how the Node policy layer, Ollama provider, Python tools, and UI fit together.

## 1. Automated verification

From the repository root:

```bash
npm ci
npm run lint
npm test
npm run build
PYTHONPATH=tools python3 -m unittest discover tools/tests -v
git diff --check
```

Expected result:

- TypeScript completes without errors.
- All Vitest files pass.
- Vite and the bundled Node server build under `dist/`.
- All Python tool tests pass.
- `git diff --check` prints nothing.

The focused tests are useful while learning individual layers:

```bash
npm test -- src/test/aiProvider.test.ts
npm test -- src/test/deterministic.test.ts
npm test -- src/test/toolService.test.ts
npm test -- src/test/CapabilityPanel.test.tsx
PYTHONPATH=tools python3 -m unittest tools.tests.test_service -v
```

## 2. Start the complete local stack

Install the text model and project dependencies once:

```bash
ollama pull qwen3:4b-instruct
npm ci
cd tools
uv sync --locked
cd ..
npm run setup:local
```

Start the Python tools in terminal A:

```bash
npm run tools
```

Start Tempo in terminal B. Both processes load the generated root `.env`:

```bash
npm run dev
```

Open `http://127.0.0.1:3000`. The generated token remains ignored and local to this checkout.

## 3. Provider and capability status

Inspect the raw status:

```bash
curl -s http://127.0.0.1:3000/api/ai/status | python3 -m json.tool
```

Verify:

- `provider` is `ollama`.
- `model` is the configured text model.
- `modelDigest` matches the locally installed Ollama model.
- `promptVersion` is `tempo-core-v2`.
- `queue.running` is false while idle.
- `localTools.available` is true when terminal A is running.
- The date and schedule tools are listed as available.

In the UI, select the model/capability button in the header. Verify that all feature-loss-register rows are visible, including current facts, citations, PDF, OCR, voice, memory, calendar, files, external actions, parallel requests, cloud deployment, and output-quality limitations.

After running any AI action, reopen the panel. `Last inference` should show an outcome and latency. Server logs should contain only diagnostic metadata such as model, digest, prompt version, latency, and outcome, never the prompt or task contents.

## 4. Brain-dump parsing and confirmation

Enter a brain dump containing several tasks, priorities, and estimates. For example:

```text
Pay the electricity bill today. Submit the project report next Friday evening. Buy coffee sometime.
```

Verify:

- Tempo proposes separate tasks.
- Priorities are only High, Medium, or Low.
- Urgency is between 1 and 10.
- Generated subtasks contain bounded estimates.
- Tasks are shown in a "Review before adding" step before being added (implemented 14 November 2026; before that, extraction inserted tasks directly).
- Each task can be unticked, and its title, priority and due date edited.
- A deadline the resolver could not turn into a date is flagged on its task.
- Discarding the review does not change stored tasks and keeps the typed text.
- Confirming adds only the ticked tasks to browser-local storage and clears the text box.

Raw API equivalent:

```bash
curl -s http://127.0.0.1:3000/api/ai/parse \
  -H 'Content-Type: application/json' \
  -d '{"prompt":"Submit the project report next Friday evening","timezone":"UTC"}' \
  | python3 -m json.tool
```

## 5. Deterministic deadline reconciliation

With the Python tool service running, test these supported forms:

- `today`
- `tomorrow`
- `friday`
- `next friday`
- `next friday morning`
- `next friday afternoon`
- `next friday evening`

For a relative deadline, verify that `dueDate` matches the next occurrence in the configured timezone. The model's proposed date must not override the deterministic result.

Then enter an unsupported phrase such as:

```text
Review the architecture in two weeks.
```

If the model preserves `in two weeks` as the deadline, Tempo should show a warning and omit the unverified `dueDate` instead of silently accepting model arithmetic.

Stop terminal A and repeat a supported relative-date request. Text parsing should still work, but Tempo should warn and leave the relative date unresolved. Restart terminal A afterward.

Test an explicit absolute deadline:

```text
File the report by 2026-08-15T17:00:00Z.
```

Verify that the absolute value becomes authoritative without calling the relative-date resolver.

## 6. Deterministic daily scheduling

Create several tasks with different urgency, deadlines, and estimated subtask minutes. Select **Auto-plan day**.

Verify:

- The Python scheduler, not Ollama, chooses times.
- Blocks remain within the configured workday (`09:00–23:00` by default).
- Blocks do not overlap.
- A ten-minute break separates scheduled tasks.
- Higher urgency and earlier deadlines are considered first.
- Regenerated plans begin at the next ten-minute slot after the current time in the browser's timezone, never in the past.
- Advice uses the next incomplete supplied subtask when available and never invents project details.
- Scheduling does not call Ollama; stopping Ollama does not affect deterministic plan generation.

Expand **Fixed commitments**, add an **Evening class** for today from `20:30` to `21:30`, and regenerate the plan. Verify:

- The class appears as a reserved block in chronological order on the timeline.
- No generated task overlaps `20:30–21:30`; work that would cross the reservation moves to `21:30` or later.
- Reserved time is included in capacity calculations, so work that no longer fits produces the existing visible warning.
- Refreshing the page preserves the commitment in browser storage.
- Adding an overlapping commitment or an end time before its start is rejected.
- Removing a commitment clears the stale plan and requires regeneration.
- A stale server response that does not acknowledge every submitted commitment is rejected instead of being displayed.

Manual commitments are intentionally separate from future ICS/CalDAV calendar connectors: Tempo does not inspect or synchronize a calendar in this MVP.
The automated scheduler test also fixes the planning cursor at `20:10` and proves that a 30-minute task moves to `21:30`.

Raw schedule request:

```bash
curl -s http://127.0.0.1:3000/api/ai/schedule \
  -H 'Content-Type: application/json' \
  -d '{"tasks":[{"id":"one","title":"Urgent report","urgency":9,"dueDate":"2026-07-19T17:00:00Z","subtasks":[{"title":"Draft","estimatedMinutes":60}]},{"id":"two","title":"Routine cleanup","urgency":3,"subtasks":[{"title":"Clean","estimatedMinutes":30}]}],"fixedCommitments":[{"id":"class","title":"Evening class","start":"20:30","end":"21:30"}]}' \
  | python3 -m json.tool
```

To test overflow, create two tasks with 480-minute estimates. Only feasible work should be scheduled, and the response/UI should warn that work did not fit instead of silently dropping it.

Select **Daily brief** under the chat with several at-risk tasks; it must appear in the chat thread, not a popup. No brief request should run automatically at startup. The result should render headings and readable lists; JSON-shaped model output must be normalized rather than displayed as braces or property names. Select **Cancel** during generation to abort the request, then verify that a completed brief opens from its same-day cache without another model call.

Select **Proactive Execute & Enrich** on a task and verify the guide appears in the chat thread as readable headings, paragraphs, and lists. It must not show raw JSON, and model-generated priority, deadline, due-date, urgency, or status fields must not appear in the draft. Save the draft, close it, and reopen it to verify saved and legacy JSON-shaped drafts are normalized too. Ask Tempo a non-mutating question and verify a JSON-shaped answer is likewise rendered as readable content.

## 7. Structured-output correction

The deterministic automated test uses a fake local Ollama response: the first response is malformed and the second is valid. Run it directly:

```bash
npm test -- src/test/aiProvider.test.ts
```

The relevant assertions verify:

- malformed output is retried;
- schema-invalid output follows the same correction path;
- no more than two correction retries occur;
- repeated invalid output returns `INVALID_OUTPUT`;
- unknown task IDs and unsupported agent tools are rejected locally.
- agent responses with more than three calls are corrected at most twice, then rejected if still invalid.
- multi-task deadline requests use one `rescheduleTasks` proposal, list every target before approval, and never create a summary task.
- relative or clock-time agent deadlines are resolved by `datetime.resolve.v1` in the browser's timezone before preview.
- approving a reschedule clears stale deadline wording; task cards and attention reasons show the same localized due time.

## 8. Queueing, cancellation, and limited VRAM

The provider serializes every `/api/chat` call, including text and vision, so only one inference reaches Ollama at a time. The focused provider tests prove that three concurrent jobs never exceed one active inference and that a queued request can be cancelled.

For a live observation, send two slow requests from separate terminals and open the capability panel while they run. The status should show one running request and, while applicable, a non-zero pending count.

Abort a waiting request with `Ctrl+C`. A cancelled inference should use the `CANCELLED` diagnostic outcome rather than continuing as an independent model call. Timing depends on local hardware, so the automated queue test is the authoritative check.

## 9. Optional vision

Install and confirm the optional model:

```bash
ollama pull qwen3-vl:2b-instruct-q4_K_M
ollama list
```

Restart Tempo, open the capability panel, and verify that image extraction is available. Upload a JPEG, PNG, or WebP containing clear actionable text.

Verify:

- PDF and unsupported MIME inputs are rejected.
- Inputs over 8 MB are rejected.
- The browser resizes the longest edge to at most 1280 pixels.
- Extracted tasks still pass the same task and deadline validation.
- Text features continue working if the vision model is later removed.
- `ollama ps` no longer shows the vision model retained after the request; Tempo sends `keep_alive: 0`.

The automated provider test also verifies that image data is sent to the configured vision model and that `keep_alive` is zero.

## 10. Error-state exploration

Exercise each distinct failure:

1. Stop Ollama: status and AI actions report Ollama unavailable.
2. Set `OLLAMA_TEXT_MODEL=missing:test` and restart Tempo: actions report a missing model.
3. Set a very small `OLLAMA_TIMEOUT_MS` and use a slow request: it reports a timeout.
4. Stop the Python service: deterministic tools report an unavailable capability.
5. Send malformed JSON with curl: the server returns `INVALID_INPUT`.
6. Send an unsupported image MIME or oversized image: the server rejects it before model execution.

Restore the normal environment after each case.

## 11. Local tool policy boundary

List tool capabilities:

```bash
curl -s http://127.0.0.1:3000/api/tools/capabilities | python3 -m json.tool
```

Attempt an unapproved file read:

```bash
curl -i http://127.0.0.1:3000/api/tools/execute \
  -H 'Content-Type: application/json' \
  -d '{"name":"file.read.v1","arguments":{"path":"/tmp/note.txt"}}'
```

Verify that Node rejects it with HTTP 403 before Python reads anything. The existing Python tests additionally verify configured-root enforcement. The UI approval and path-picker workflow is not implemented yet, so do not treat low-level file tools as an available product feature.

## 12. Browser-local behavior independent of AI

These behaviors should continue working with Ollama and the Python service stopped:

- create, confirm, update, complete, snooze, and dismiss tasks;
- task, habit, draft, schedule, focus, and history persistence in localStorage;
- deterministic deadline escalation for stored dates;
- focus timer start, pause, break, and completion behavior;
- habit streak behavior;
- browser notifications when permission is available;
- task-mutation confirmation gates.

Reload the page after changing each data type and verify it remains. Clear site storage only when you intentionally want to reset the test data.

Backup (implemented 14 November 2026): in the Backup card, **Export backup** downloads `tempo-backup-YYYY-MM-DD.json` containing every `tempo_*` storage key. **Import backup** asks for confirmation, replaces all Tempo data with the file's contents and reloads; a file that is not a Tempo backup is rejected and nothing changes. Focused tests: `npm test -- src/test/backup.test.ts src/test/TaskPreview.test.tsx src/test/BrainDump.test.tsx`.

## 13. Offline boundary check

Open browser developer tools, select the Network panel, and exercise parsing, scheduling, vision, and capability status. Runtime requests should target only `127.0.0.1`/`localhost`; no cloud-model or hosted-search request should appear.

The following repository check should find no active hosted-model route or SDK dependency:

```bash
rg -n 'hosted-model|cloud-model|external-search' package.json package-lock.json server.ts server src
```

Expected result: no matches.

## Known limits while testing

- The deterministic date resolver intentionally supports a bounded phrase set.
- The Python service is required for verified relative dates and feasible schedules.
- Snapback interoperability is design-only future work and has no active runtime surface.
- PDF, OCR, local Whisper, web research, citations, semantic memory, calendar connectors, and external-action UI are future roadmap work.


## Extraction warning regression checkpoint — 3 November 2026

`src/test/ParseWarnings.test.tsx` sends synthetic text/image parse responses with
multiple warnings through the real App handlers. All nonblank string warnings
must appear together, preserving their order and line breaks; malformed values
must not become object text. `src/test/ToastContext.test.tsx` creates two
notifications at the same timestamp and closes one; the other must remain.

```bash
npm test -- src/test/ParseWarnings.test.tsx src/test/ToastContext.test.tsx
npm test
npm run lint
npm run build
```

Focused result: **4 passed**, TypeScript check and production build passed.
Full suite: **56 passed across 18 files in 44.07 s**. This does not qualify live Ollama extraction: model provisioning
remains deferred. Brain-dump tasks still insert immediately; a confirmation/
clarification redesign needs the owner's repo-specific scope and retention answer.

A clean `npm ci` initially failed because optional platform records were missing
from the tracked lockfile. The repair adds 98 missing records and preserves every
existing package entry/version and the package manifest. `npm ci` then installed
341 packages successfully. Use the project `node_modules`; no extra app runtime
or browser was installed. The disposable installation cache is separate in `/tmp`.
