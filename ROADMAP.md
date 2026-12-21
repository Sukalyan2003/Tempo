# Tempo roadmap

The only plan for Tempo. Status of what works is in `PROJECT_MODEL.md`; this file lists only what is left.

**Today:** one chat for task entry, questions and proposals; extracted tasks go through a review step
before they are added; deterministic date resolution (`datetime.resolve.v1`) and daily scheduling
(`schedule.build.v1`); manual fixed commitments; JSON backup export/import; local Ollama model. Data lives
in browser localStorage.

**Feature freeze:** nothing under "Next" or "Later" starts until real use names the friction. When the
freeze ends, pick at most two items, from real use first and from "Next" second.

## Rules every item keeps

- The model proposes; deterministic code computes dates, durations and schedules and validates every
  proposal. No model-written date is stored.
- Nothing is written without a preview the user can edit or reject. Deleting is undoable.
- Local first: no cloud model, no telemetry, loopback only. Integrations are opt-in, one at a time.
- Each change ships with focused tests, `npm test`, `npm run lint`, the Python tool tests and one live
  browser run with the date tool running.

## Now: evaluation and fixes (allowed during the freeze)

1. **Daily use.** Owner restarts Tempo (`npm run tools` and the server), adds real tasks, presses
   **Export backup** once, and logs each friction point.
2. **Labelled notes set.** 30 to 50 realistic notes with the tasks and deadlines a person would expect,
   scored separately for the model (task split, titles) and for the date code. Past real bugs (first
   deadline applied to every task; legacy browser timezone name) are fixtures in it.
3. **Live browser check.** One scripted run in a real browser with the real timezone and the date tool
   running, kept as a repeatable check. Unit tests alone missed two real bugs.
4. **Recoverable date-tool errors and the unsupported wording list.** When the tool cannot resolve a
   phrase it returns a structured error naming the phrase, never a guess; the model then asks or leaves
   the deadline empty. Each such phrase is added to a list of unsupported wordings shown in the app.

## Next: candidates once the freeze ends (ranked)

Real-use friction so far: asking the chat for a fixed or recurring commitment ("a fixed commitment at noon every
day") creates a task instead; fixed commitments can only be set in the planner panel, one day at a time. Overdue
tasks are described as "past" in answers instead of being flagged.

1. **Many tasks from one paste, with nesting.** One paragraph becomes N drafts in the existing review
   step, keeping parent/child structure (as Todoist Ramble does from speech).
2. **Day plan as a preview.** The scheduler proposes time blocks for the day; the user accepts all or
   each block before anything is placed (as Morgen's AI Planner and Reclaim do).
3. **Roll over unfinished tasks.** Each morning, unfinished tasks from yesterday are offered for today,
   deterministically (as Structured's Replan does).
4. **Overcommitment warning.** Compare the total estimated duration with free time in the workday and
   say how much does not fit. Pure arithmetic (as Sunsama does).
5. **Restorable "Removed" bin** for anything deleted from chat, included in the backup (as Akiflow does).
6. **Frames.** Named recurring time windows (for example "deep work, mornings") that the scheduler
   fills first (as Morgen does).
7. **Clarifying questions** only for consequential gaps (a deadline that cannot be resolved, two
   materially different readings). Optional details never trigger a question.
8. **Weekly objectives** with linked tasks, and **saved filters** (smart lists).

## Later: only when real use asks for it

- **Calendar and export.** Local ICS read and create, optional CalDAV sync; Markdown and ICS export next
  to the existing JSON backup. Google Calendar only if named.
- **Tool contract and consent.** Formal versioned schemas for every tool; Node validates tool results;
  one-step approval for sensitive reads and external writes, invalidated when arguments change; redacted
  audit records; idempotent external writes; scoped file roots and draft-write previews; separate email
  draft and always-confirmed send tools.
- **Weak-model orchestration.** Offer only the tools relevant to a request; separate proposal from
  execution with source-labelled results; persist recoverable workflows; stop repeated invalid calls.
- **Documents, speech, web research and memory.** PDF text, OCR, transcription, cited web search and
  semantic memory. Open question for the owner: build these in Tempo or call the sibling apps
  (Video-editor transcription, NewsTrellis search and fetching, RAG retrieval). Local speech
  recognition competes with the chat model for the 4 GB GPU; browser speech recognition sends audio to
  a server, so neither is a default.
- **Snapback focus integration.** A versioned loopback protocol (`/api/interop/v1`: hello, tasks,
  commands, ack, outcomes) owned by Tempo. Requirements: per-task opt-in; both apps fully usable alone;
  advertise only implemented capabilities; durable outbox, inbox and idempotency keys that survive a
  crash; one-time pairing token sent only in the `Authorization` header, with rotation; start with
  `tasks.read` and `tasks.complete`, then snooze and focus one at a time. An in-memory prototype exists
  in git history (`git show 0311bad:server/interop.ts`); use it as reference only, do not cherry-pick.
- **Multi-device sync.** A separate authenticated profile with conflict handling and encryption
  designed first; loopback-only stays the default.

## Not planned

- Cloud scheduling agents or hosted models.
- Voice input by default (see the GPU and privacy note above).
- Background or automatic model runs; every model call is user-started and cancellable.

## Done means

For each milestone: integrate overlapping changes and remove dead code; reconcile this roadmap,
`PROJECT_MODEL.md`, `README.md` and `TESTING.md` with what works; run the checks above and record exact
results, keeping live-model and owner acceptance separate from automated coverage; commit when
authorized; hand back one usable slice and use it before building more.
