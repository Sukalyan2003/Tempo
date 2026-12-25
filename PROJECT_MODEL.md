# Tempo: how it works

What exists, and what to be careful with. Plans are in `ROADMAP.md`. History is in Git: the long dated version of
this file is `git show ca4f59d:PROJECT_MODEL.md`. Updated 25 December 2026.

## Map

| Part | File |
|---|---|
| Page state, tasks, escalation, notifications | `src/App.tsx` |
| The one chat | `src/components/TempoChat.tsx` |
| New tasks, or a question or change (no model) | `src/chatRouting.ts` |
| Review before tasks are added | `src/components/TaskPreview.tsx` |
| Applying approved changes | `src/agentReducer.ts` |
| Backup file | `src/backup.ts` |
| Server routes | `server.ts` |
| Ollama: queue, schemas, checks, retries | `server/aiProvider.ts` |
| Dates and day plan, server side | `server/deterministic.ts` |
| Date tool and scheduler (Python, port 8765) | `tools/tempo_tools/service.py` |
| Live browser check | `scripts/live-check.cjs` |

React page, Express server on 127.0.0.1:3000, a small Python service with a token, and a local Ollama model. All
data is in the browser's storage; there is no database.

**Data flow:** note → model extracts tasks → code finds each task's own date wording in the note → Python turns it
into a date → review step → stored. Questions and changes: the model proposes, the user approves, code applies.
Day plan: code only, no model.

## Decisions

- **The model never sets a date.** It copies the wording; Python calculates. Wording that cannot be understood is
  reported and the date stays empty. A date the note does not mention is dropped.
- **Nothing is stored without a review or an approval.**
- **One model request at a time**, because the GPU has 4 GB.
- **One chat, no result pop-ups** (owner, 16 November).
- **Tempo does not replace Todoist** (owner, 25 December). See "Long term" in `ROADMAP.md`.
- **Tasks, chats and history stay until deleted** (owner, 3 November).

## Careful with

- Dates and the day plan need both processes: `npm run tools` and `npm start`.
- `npm start` builds first. It once served an old build without the date fixes: every "tomorrow at 3 pm" became 5 pm
  while all unit tests passed.
- Browser storage belongs to one browser and one port. The backup file is the only other copy.
- "friday" and "next friday" mean the same day. A bare hour from 1 to 6 is read as the afternoon.
- Browsers report old timezone names ("Asia/Calcutta"); `LEGACY_TIMEZONES` in the date tool maps them.
- Overdue tasks are raised in urgency automatically, without asking.
- The file tools in the Python service are prototypes guarded only by an `approved` flag. The page does not use them.
- `.env*` files are off-limits to agents.

## Check

`npm run lint`, `npm test` (93 tests), `PYTHONPATH=tools python3 -m unittest discover tools/tests` (11 tests), then
with both processes running `node scripts/live-check.cjs` (one real note, a real browser, about 20 seconds; the
file's first lines name the two settings it needs).
