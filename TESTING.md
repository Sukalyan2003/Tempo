# Tempo exploration and test guide

This guide covers the behavior implemented so far. Run the automated suite first, then use the manual scenarios to understand how the Node policy layer, Ollama provider, Python tools, UI, and Snapback protocol fit together.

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
```

Start the Python tools in terminal A. The literal token below is disposable and intended only for loopback exploration:

```bash
cd tools
TEMPO_TOOLS_TOKEN=tempo-manual-local-only uv run tempo-tools
```

Start Tempo with the same tool token in terminal B:

```bash
TEMPO_TOOLS_TOKEN=tempo-manual-local-only \
TEMPO_INTEGRATION_TOKEN=tempo-snapback-manual-only \
TEMPO_TIMEZONE=UTC \
npm run dev
```

Open `http://127.0.0.1:3000`. Do not reuse these example tokens outside this local test.

## 3. Provider and capability status

Inspect the raw status:

```bash
curl -s http://127.0.0.1:3000/api/ai/status | python3 -m json.tool
```

Verify:

- `provider` is `ollama`.
- `model` is the configured text model.
- `modelDigest` matches the locally installed Ollama model.
- `promptVersion` is `tempo-core-v1`.
- `queue.running` is false while idle.
- `localTools.available` is true when terminal A is running.
- The date and schedule tools are listed as available.

In the UI, select the model/capability button in the header. Verify that all feature-loss-register rows are visible, including current facts, citations, PDF, OCR, voice, memory, calendar, files, external actions, parallel requests, cloud deployment, and output-quality limitations.

After running any AI action, reopen the panel. `Last inference` should show an outcome and latency. Server logs should contain only diagnostic metadata such as model, digest, prompt version, latency, and outcome—never the prompt or task contents.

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
- Tasks are shown for confirmation before being added.
- Rejecting the proposal does not mutate the stored tasks.
- Confirming adds the tasks to browser-local storage.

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

- The Python scheduler—not Ollama—chooses times.
- Blocks remain within 09:00–17:00 by default.
- Blocks do not overlap.
- A ten-minute break separates scheduled tasks.
- Higher urgency and earlier deadlines are considered first.
- Ollama may improve the advice text but cannot change task IDs, titles, times, or ordering.
- If Ollama is stopped, the feasible schedule still appears with deterministic advice and a warning.

Raw schedule request:

```bash
curl -s http://127.0.0.1:3000/api/ai/schedule \
  -H 'Content-Type: application/json' \
  -d '{"tasks":[{"id":"one","title":"Urgent report","urgency":9,"dueDate":"2026-07-19T17:00:00Z","subtasks":[{"title":"Draft","estimatedMinutes":60}]},{"id":"two","title":"Routine cleanup","urgency":3,"subtasks":[{"title":"Clean","estimatedMinutes":30}]}]}' \
  | python3 -m json.tool
```

To test overflow, create two tasks with 480-minute estimates. Only feasible work should be scheduled, and the response/UI should warn that work did not fit instead of silently dropping it.

Open the daily brief with several at-risk tasks. It should render headings and readable lists. If the small model returns a JSON-shaped brief, Tempo must normalize it rather than displaying braces, property names, or raw JSON.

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

## 12. Implemented Snapback subset

The implemented subset is task snapshot reading and idempotent task-completion outcomes. Focus and snooze commands are not implemented yet even though the current handshake contract still lists them; that mismatch is tracked in `ROADMAP.md`.

After opting a task into **Share next action with Snapback**, inspect the snapshot:

```bash
curl -s http://127.0.0.1:3000/api/interop/v1/tasks \
  -H 'Authorization: Bearer tempo-snapback-manual-only' \
  | python3 -m json.tool
```

Verify that:

- only opted-in tasks appear;
- IDs are namespaced as `tempo:<id>`;
- the snapshot exposes a small next action rather than the complete internal task object;
- revisions increase monotonically while the process is running;
- a missing or invalid bearer token is rejected.

Copy an external task ID from the snapshot and submit a completion outcome:

```bash
curl -s http://127.0.0.1:3000/api/interop/v1/outcomes \
  -H 'Authorization: Bearer tempo-snapback-manual-only' \
  -H 'Content-Type: application/json' \
  -d '{"outcomes":[{"id":"manual-outcome-1","idempotencyKey":"manual-key-1","type":"task.completed","externalId":"tempo:REPLACE_WITH_TASK_ID","occurredAt":"2026-07-18T12:00:00Z"}]}' \
  | python3 -m json.tool
```

Within about five seconds, Tempo should complete the matching task. Replaying the same idempotency key must not apply the completion twice. Restarting Tempo currently clears interoperability state; persistence is future work.

## 13. Browser-local behavior independent of AI

These behaviors should continue working with Ollama and the Python service stopped:

- create, confirm, update, complete, snooze, and dismiss tasks;
- task, habit, draft, schedule, focus, and history persistence in localStorage;
- deterministic deadline escalation for stored dates;
- focus timer start, pause, break, and completion behavior;
- habit streak behavior;
- browser notifications when permission is available;
- task-mutation confirmation gates.

Reload the page after changing each data type and verify it remains. Clear site storage only when you intentionally want to reset the test data.

## 14. Offline boundary check

Open browser developer tools, select the Network panel, and exercise parsing, scheduling, vision, and capability status. Runtime requests should target only `127.0.0.1`/`localhost`. No Gemini, Google Search, or other cloud-model request should appear.

The following repository check should find no active Gemini API route or package:

```bash
rg -n '@google/genai|/api/gemini' package.json package-lock.json server.ts server src
```

Expected result: no matches.

## Known limits while testing

- The deterministic date resolver intentionally supports a bounded phrase set.
- The Python service is required for verified relative dates and feasible schedules.
- Schedule state is browser-local; interoperability queues are still process-memory-only.
- Focus and snooze interoperability capabilities are not implemented.
- PDF, OCR, local Whisper, web research, citations, semantic memory, calendar connectors, and external-action UI are future roadmap work.
