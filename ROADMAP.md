# Tempo roadmap

The only plan for Tempo. Status of what works is in `PROJECT_MODEL.md`; this file lists only what is left.

**Today:** one chat for task entry, questions and proposals; extracted tasks go through a review step
before they are added; deterministic date resolution (`datetime.resolve.v1`) and daily scheduling
(`schedule.build.v1`); manual fixed commitments; JSON backup export/import; local Ollama model. Data lives
in browser localStorage.

**Feature freeze:** nothing under "Next" or "Later" starts until real use names the friction. When the
freeze ends, pick at most two items, from real use first and from "Next" second.

**Role (owner, 25 December 2026):** Tempo does not replace Todoist any time soon. The owner has used free Todoist
for years, on several platforms, without connectors or Ramble. Tempo was built to try an AI angle on that and is not
in regular use. Replacing Todoist is a possible long-term goal; see "Long term" below.

## Rules every item keeps

- The model proposes; deterministic code computes dates, durations and schedules and validates every
  proposal. No model-written date is stored.
- Nothing is written without a preview the user can edit or reject. Deleting is undoable.
- Local first: no cloud model, no telemetry, loopback only. Integrations are opt-in, one at a time.
- Each change ships with focused tests, `npm test`, `npm run lint`, the Python tool tests and one live
  browser run with the date tool running.

## Now: evaluation and fixes (allowed during the freeze)

1. **Occasional use, only if the owner wants to.** Todoist stays the daily app. When Tempo is used, log each
   friction point and press **Export backup** once.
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
- **Multi-device sync.** Now part of "Long term" below.

## Long term: the owner's own system in place of Todoist

Only if the owner decides to leave Todoist. Everything lives in this codebase, taking the best ideas from Todoist,
Super Productivity and similar tools. Nothing here is started or approved.

**What it must match before switching is realistic**

1. **Everywhere:** computer and phone, usable offline, changes synced without losing edits.
2. **Fast capture:** one line of text with date, repeat, project, label and priority, in a few seconds, without
   waiting for a model.
3. **The everyday basics:** recurring tasks, reminders that reach the phone, projects, sections, sub-tasks,
   labels, saved filters, Today and Upcoming views, search, completed history.
4. **Moving in and out:** import from Todoist with nothing lost; full export at any time.

**What would make it better than Todoist**

- From Tempo: messy notes to reviewed tasks, dates calculated by code, a day plan that fits the free hours.
- From Super Productivity: planned day beside calendar events, time tracking, focus sessions, break reminders,
  boards, and encrypted sync the owner can host.
- From the "Next" list: roll-over of unfinished tasks, overcommitment warning, recurring time windows.

**Order of work**

1. Move tasks from browser storage to a small server database, with login, backups and tested restore.
2. Make the page installable on a phone (one web app for every platform), offline first, then add sync with
   conflict handling.
3. Add the basics above, then the Todoist import.
4. Use it beside Todoist for a month. Switch only if nothing was lost or missed.

**Hosting (open, decide at step 1).** Options: the owner's PC reached over a private network (free, private, but
only while the PC is on); a small always-on device at home; or a free hosting tier, if one fits without a credit
card. The first two keep tasks private. In every case tasks, sync and reminders must work without the model, because
the model runs on the owner's PC; AI features simply wait until that PC is reachable. Any use beyond this computer
needs login, encrypted connections and a deliberate change to the loopback-only rule.

**Main risks:** phone reminders and sync conflicts are the hard parts, and maintenance never ends.

## Not planned

- Cloud scheduling agents or hosted models.
- Voice input by default (see the GPU and privacy note above).
- Background or automatic model runs; every model call is user-started and cancellable.

## Done means

For each milestone: integrate overlapping changes and remove dead code; reconcile this roadmap,
`PROJECT_MODEL.md`, `README.md` and `TESTING.md` with what works; run the checks above and record exact
results, keeping live-model and owner acceptance separate from automated coverage; commit when
authorized; hand back one usable slice and use it before building more.
