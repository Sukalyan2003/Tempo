# Tempo: current owner walkthrough

Use <http://127.0.0.1:3000>. The app and local deterministic date/scheduling
service were started on 3 November 2026. Existing `.env` and `node_modules` were
reused; the Python tool service uses system Python and stdlib, with the same local
token loaded privately from `.env`. No extra environment or model was installed.

## Check this now, without models

1. Open the model/capability button in the header. Expect Ollama reachable but
   text/vision unavailable because its model list is empty. Local date/scheduling
   tools are running. Do not follow install-model instructions for this review.
2. Use your existing tasks. If the task list is empty, choose **Load sample tasks**.
   These fictional tasks are only demo content; they are not AI output.
3. Switch between **List View** and **Eisenhower Matrix**. Find the same task and
   inspect its priority, urgency and due date. Report any confusing classification
   or control; automatic escalation of overdue tasks is existing behavior.
4. Choose **Focus** on a task, start/pause the timer, then close Focus Mode. The
   task should remain available. Avoid **Proactive Execute & Enrich**, **Break
   down further**, briefs and AI chat for now: they require the deferred model.
5. Choose **Auto-plan day**. The deterministic service should arrange estimated
   work in the remaining configured workday. Near/after its end, no capacity or
   overflow is an expected outcome; it must not invent time in the past. Under
   **Fixed commitments**, optionally add an upcoming slot today inside working
   hours, then regenerate. Task blocks must not overlap that slot.
6. Mark one disposable sample task complete if using demo data, then refresh.
   Remaining tasks, completion state and fixed commitments should persist in
   this browser. Do not clear site storage to reset the walkthrough.

Stop at the first broken action or lost state. Send the action, expected result,
actual result and any visible error. If it works, report which parts you tried
and what felt awkward; a short review is enough.

## Approved next milestone, not available yet

The owner approved a compact editable preview of extracted tasks, with questions
only for important missing/ambiguous details and one batch-add action. It has not
been implemented. Current extraction adds tasks immediately when a model is
available, so the older test guide's confirmation-preview expectations describe
a gap, not something to accept today. Model-backed parsing and multiple-warning
readability will be reviewed when provisioning resumes.

Retention decision: tasks (including completed tasks), chats and action history
stay until explicitly deleted, with separate chat clearing and no automatic
expiry. Existing localStorage can be lost by clearing browser data; this is not
a backup. The forthcoming milestone must audit deletion controls against the
confirmed policy; this document does not claim that audit is complete.

## More detail later

[TESTING.md](../TESTING.md) is the broader developer/manual test reference.
Skip its installation/model-pull steps in this already-started workspace.
[ROADMAP.md](../ROADMAP.md) records approved next work and the recurring
consolidation/code-cleanup step after every major milestone.
