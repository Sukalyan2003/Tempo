# Tempo implementation roadmap

## Model/review follow-up, 3 November 2026

Capability discovery replaces hardcoded Qwen defaults. Generic model prompts; explicit pins preserved, 4096 default context, unload after inference. 59 tests, tsc and build passed. Live model checks await shared provisioning. See the parent `SHARED_MODEL_SETUP.md` for hardware selection and current setup.


This file is the living source of progress for Tempo's offline core, capability packs, and explicitly deferred integrations. Update the checkboxes and notes in the same commit as each implementation change.

Status meanings: `[x]` complete, `[~]` partially implemented, `[ ]` not started.

## Current owner-confirmed next milestone — 3 November 2026

> **Delivered 14 November 2026 as a pre-trial fix** (the owner delegated the choice; see
> `../NEXT_SESSION_CONTEXT.md` section 0, findings E4-E5). Text and image extraction now open a review
> step (`src/components/TaskPreview.tsx`): untick, edit title, priority or date, then add the selected
> tasks together; discarding stores nothing and keeps the typed text. Not delivered: model-asked
> clarification questions. Ambiguity is shown as the parser's warnings and a per-task note when deadline
> wording was not resolved. Everything else in this roadmap stays frozen.

Build a compact editable task preview; ask only about important missing or
ambiguous details, then add selected tasks together. This is approved scope,
not delivered behavior as written on 3 November; see the note above for what exists now.
Keep tasks (including completed tasks), chats and action history until explicit
deletion; clear chat separately from tasks; no automatic expiry. Existing browser
localStorage is not a backup or synchronization system. Google Calendar remains
deferred. The next milestone must verify these rules and record remaining gaps.


## Attribution work approved by the owner, 15 November 2026

Goal: the app does every non-model task correctly, so a wrong task or date can only be
the model's (`../NEXT_SESSION_CONTEXT.md` decision 15, section G). Both bugs fixed on
15 November had passed all 80 unit tests.

- [ ] Labelled notes set: 30 to 50 realistic notes with the tasks and deadlines a person
  would expect, scored separately for the model and for the date code.
- [ ] Live browser check: one scripted run in a real browser with the real timezone and
  the date tool running, kept as a repeatable check.
- [ ] Unsupported wording list: state which deadline phrasings the date tool does not
  understand (for example "in two weeks") and show that in the app.

Added 9 December 2026 (source: QuantLab and mle-agent write-ups at rohanjk.xyz (author's own figures, not checked here)); not started:

- [ ] Recoverable date-tool errors: when the tool cannot resolve a phrase it returns a
  structured error naming the phrase instead of a guess, so the model can ask or leave the
  deadline empty. Each such phrase feeds the unsupported wording list. (QuantLab agentic:
  tools refuse what they cannot compute and return errors the model can recover from)
- [ ] Put past real failures into the labelled notes set as fixtures (the 15 November
  first-deadline and timezone bugs both passed 80 unit tests).

## Recurring milestone step: consolidate all changes and clean up the code

Owner requirement, 3 November 2026: run this step **after every major change or
relevant milestone**, before starting the next feature layer. It is a recurring
part of delivery, not one final cleanup phase. A substantial feature, behavior
repair, refactor or completed phase each gets its own recorded checkpoint.
Copy this checklist into that milestone's progress/evidence entry and record
completed items, checks actually run, and any justified deferred item.

- [ ] Review the whole milestone diff, integrate overlapping changes and remove
  obsolete experiments, duplicate logic, dead code, stale comments and unused
  imports/dependencies when supported by callers/tests. Keep cleanup within the
  changed behavior; preserve unrelated work and compatibility.
- [ ] Reconcile the roadmap, contracts, user walkthrough, project model and
  current handoff with what actually works and the known limitations.
- [ ] Run the strongest relevant deterministic checks and inspect changed UI or
  output artifacts when applicable. Record exact results; keep live-model and
  owner acceptance separate from automated coverage.
- [ ] Remove only disposable artifacts/caches whose consumers are finished.
  Preserve originals, user data, retained evidence, delivery outputs and shared
  runtimes according to this project's retention rules.
- [ ] Review staging scope and prepare coherent logical commits when authorized;
  retain unrelated changes. Publication/push still needs its own authorization.
- [ ] Hand back one usable slice and its short review/understanding checkpoint.
  Address demonstrated failures before expanding scope. If the slice works, use
  it rather than inventing more work just to continue building.

Do not mark this recurring step complete for future milestones or retroactively
claim that an older milestone passed it. Code cleanup changes require focused
regression coverage and the relevant checks before the milestone closes.

## Portfolio MVP 0.1.0

- [x] Standalone local-first workflow from brain dump through confirmed task, schedule, draft, and focus session.
- [x] Deterministic validation at model and tool trust boundaries.
- [x] Explicit capability degradation and no active partial integrations.
- [x] Automated TypeScript, UI, Python, build, audit, and diff verification.
- [x] GitHub Actions CI with verified local-runtime artifact delivery.
- [x] Portfolio README, architecture diagrams, test guide, changelog, and honest scope statement.
- [x] Reproducible local setup with an ignored random-token `.env` shared by Node and Python services.

## 1. Deterministic offline core

- [x] Provider-neutral AI interface and local Ollama provider.
- [x] Stable `/api/ai/*` routes and local structured-response validation.
- [x] Optional vision detection, input limits, resizing, and model unload.
- [x] Reconcile relative deadlines with `datetime.resolve.v1`; discard unverified model dates with a visible warning.
- [x] Build daily plans with `schedule.build.v1` rather than model arithmetic.
- [x] Retry invalid structured responses at most twice with correction feedback.
- [x] Serialize model inference, cancel abandoned requests, and expose queue state.
- [x] Report model digest, prompt version, and privacy-safe latency/outcome diagnostics.
- [x] Show every feature-loss-register item in the capability panel.
- [x] Add automated vision request coverage and document the installed-model smoke test.
- [x] Preserve relative wording from the original brain dump so model-converted dates cannot bypass deterministic validation.
- [x] Normalize JSON-shaped small-model daily briefs into readable Markdown.
- [x] Normalize JSON-shaped task enrichments, saved drafts, and conversational answers into readable Markdown.
- [x] Keep agent explanations visible alongside mutation proposals without bypassing confirmation.
- [x] Retry malformed or excessive agent tool calls twice while retaining the three-call safety limit.
- [x] Support validated bulk deadline proposals for requests that refer to multiple existing tasks.
- [x] Resolve agent-proposed deadline phrases deterministically instead of trusting model date arithmetic.
- [x] (16 November 2026) One chat for all model output (tasks to review, answers, proposals, daily brief, task guides); deterministic routing between new tasks and questions.
- [x] (15 November 2026) Deadlines are taken from each task's own clause, legacy browser timezone names are accepted, "tonight" is supported, and a stopped date tool is reported once.
- [x] (14 November 2026) Agent `createTask` now takes the user's deadline wording, resolves it with `datetime.resolve.v1`, drops any model-written date and keeps unresolved wording as text (prompt version `tempo-core-v2`). Earlier state: today only reschedule calls are reconciled and a created task keeps the model's `dueDate` (`server/deterministic.ts` `reconcileAgentActionDates`, `src/agentReducer.ts`).
- [x] Keep task-card and attention-section deadline displays synchronized after rescheduling.
- [x] Anchor regenerated daily plans to the current local time and remove invented model-written schedule advice.
- [x] Make the deterministic workday window configurable instead of hard-coding its end time.
- [x] Persist manual fixed commitments and prevent generated work from overlapping reserved times.

## 2. Capability tool contract and consent

- [~] Authenticated loopback Node policy layer and Python tool service.
- [~] Deterministic date, schedule, scoped file-read, and create-only draft tools.
- [ ] Formal immutable input/output schemas for every tool version.
- [ ] Validate tool results in Node and standardize provenance, warnings, and truncation.
- [ ] Add preview and one-call approval UI for sensitive reads and external writes.
- [ ] Add redacted audit records and invalidate approval when arguments change.
- [ ] Connect relevant approved local tools to agent workflows.

## 3. Documents and speech

- [ ] Implement embedded PDF text and metadata extraction.
- [ ] Implement local OCR for scanned PDFs and images.
- [ ] Implement Faster Whisper transcription with INT8 and CPU fallback.
- [ ] Add resource limits, fixtures, and extraction/transcription quality tests.

## 4. Internet research and citations

- [ ] Implement approval-gated SearXNG search.
- [ ] Implement safe webpage retrieval with redirect and SSRF protection.
- [ ] Extract readable text and preserve source metadata.
- [ ] Generate citations from retrieved provenance.
- [ ] Isolate fetched prompt injection and disable all network tools offline.

## 5. Local semantic memory

- [ ] Add `qwen3-embedding:0.6b` embedding support.
- [ ] Store selected-source chunks, hashes, timestamps, and embeddings in SQLite.
- [ ] Re-index changed sources only and show retrieval attribution.
- [ ] Support source deletion and full index rebuild.

## 6. Calendar, files, and external actions

- [x] Add browser-local manual commitments to deterministic daily planning.
- [ ] Add configured-root file selection and draft-write previews.
- [ ] Add local ICS read/create and optional CalDAV synchronization.
- [ ] Add separate email draft and always-confirmed send tools.
- [ ] Add approved URL opening and note/task artifact creation.
- [~] Add JSON, Markdown, and ICS import/export. JSON backup export and import of all browser-stored Tempo data exists since 14 November 2026 (`src/backup.ts`, Backup card); Markdown and ICS are not started.
- [ ] Protect every outward write with confirmation and idempotency.

## 7. Weak-model orchestration

- [~] Schema-constrained agent proposals, local validation, and three-call limit.
- [x] Prevent background daily-brief inference, cache explicit results, and provide visible cancellation controls.
- [ ] Present only request-relevant tools.
- [ ] Separate tool proposal from execution and return source-labelled results.
- [ ] Retry invalid calls at most twice and require approval after target changes.
- [ ] Persist recoverable workflows and cancel repeated invalid calls.

## 8. Future Snapback interoperability

Snapback is not part of the active Tempo MVP. The historical prototype, corrected design, recovery references, security requirements, and acceptance matrix are documented in [docs/FUTURE_SNAPBACK.md](docs/FUTURE_SNAPBACK.md).

- [ ] Recreate and test the versioned OpenAPI contract before restoring runtime routes.
- [ ] Advertise only implemented handshake capabilities.
- [ ] Persist revisions, cursors, commands, and outcomes across restarts.
- [ ] Implement focus and snooze command behavior, rate limits, and retry backoff.
- [ ] Add pairing-token generation, secure storage, and rotation.
- [ ] Implement Snapback `TempoConnector`, legacy connector, and capability registry.
- [ ] Cache task snapshots and replay queued outcomes after reconnect.

## 9. Evaluation and safety

- [~] Versioned golden-case dataset.
- [ ] Add an executable evaluation runner with model/prompt/tool versions and latency.
- [ ] Cover malformed output, dates, schedules, OCR, citations, and prompt injection.
- [ ] Test consent, changed arguments, offline network blocking, SSRF, and file roots.
- [ ] Test redacted logs and external-write idempotency.
- [ ] Run the complete Snapback compatibility and token-rotation matrix.

## 10. Optional multi-device synchronization

- [ ] Design a separate authenticated synchronization profile.
- [ ] Preserve loopback-only strict offline mode as the default.
- [ ] Define conflict handling, encryption, and recovery behavior before implementation.
