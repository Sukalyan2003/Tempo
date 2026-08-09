# Changelog

All notable changes to Tempo are documented here. Tempo follows semantic versioning from the portfolio MVP onward.

## 0.1.0 - 2026-07-28

### Added

- Local Ollama provider with structured outputs, bounded tool proposals, correction retries, serialized inference, cancellation, and privacy-safe diagnostics.
- Deterministic relative-date reconciliation and feasible daily scheduling through an authenticated loopback Python service.
- Capability status UI that distinguishes available, degraded, and unavailable behavior.
- Optional local vision workflow with input limits, resizing, dynamic detection, and model unloading.
- Browser-local tasks, drafts, schedules, habits, focus history, escalation, notifications, and daily-brief cache.
- GitHub Actions checks for TypeScript, application tests, production builds, Python tests, and downloadable local-runtime artifacts.
- Architecture, manual testing, roadmap, and deferred-integration documentation.
- Local setup commands that generate an ignored random-token `.env` shared by Tempo and the Python service.
- Browser-local fixed commitments for classes and appointments, displayed in the daily timeline and enforced by deterministic scheduling.

### Changed

- Daily briefs are explicit, cancellable user actions and cache successful same-day results.
- Scheduling calculations are deterministic; the model may explain but cannot modify feasible blocks.
- Tempo is presented as a standalone local-first MVP with no active Snapback runtime surface.

### Fixed

- Invalid model dates can no longer bypass deterministic reconciliation by converting relative source wording to ISO values.
- Empty optional date fields from small local models are normalized safely.
- Unsupported relative dates lose unverified due dates and produce visible warnings.
- Work that does not fit the configured day is reported rather than silently omitted.
- JSON-shaped daily briefs render as readable Markdown.
- JSON-shaped task enrichments, saved drafts, and conversational answers render as readable Markdown instead of raw model output.
- Draft generation explicitly excludes task metadata, preventing enrichment output from presenting invented priorities or dates.
- Ask Tempo keeps explanatory answers visible when the same response includes mutations awaiting approval.
- Invalid Ask Tempo tool responses receive up to two bounded correction retries before failing safely.
- Ask Tempo can propose one approval-gated bulk reschedule for multiple referenced tasks instead of inventing a summary task.
- Agent deadline phrases are resolved deterministically in the browser's timezone before reschedule proposals are displayed.
- Rescheduled task cards discard stale deadline wording and display the authoritative localized due time used by escalation.
- Daily plans begin at the next ten-minute slot after the current local time and use only task/subtask facts for guidance.
- Daily planning hours are environment-configurable and default to 09:00–23:00 so useful remaining-day plans are not capped at 17:00.
- Current npm dependency advisories were resolved in the locked dependency graph.
- Daily schedules no longer place work inside manually reserved commitments, and available-capacity reporting excludes reserved minutes.
- Stale saved plans and outdated development servers can no longer silently display work that ignores current commitments.
- Fixed-commitment date and time controls remain readable in the narrow planner sidebar instead of collapsing into clipped columns.
