# Tempo architecture

Tempo is designed around one constraint: useful AI behavior must degrade honestly on local hardware without weakening deterministic correctness or user control.

## Process and trust boundaries

```mermaid
flowchart TB
    subgraph Browser[Browser trust boundary]
        UI[React UI]
        Store[(localStorage)]
        Notify[Browser notifications]
        UI <--> Store
        UI --> Notify
    end

    subgraph Node[Node orchestration boundary]
        Routes[Validated Express routes]
        Provider[Ollama provider]
        Queue[Serialized inference queue]
        Policy[Tool policy and approval checks]
        Routes --> Provider --> Queue
        Routes --> Policy
    end

    subgraph LocalModels[Local model boundary]
        Text[Text model]
        Vision[Optional vision model]
    end

    subgraph Python[Authenticated Python boundary]
        Registry[Allowlisted tool registry]
        Date[datetime.resolve.v1]
        Schedule[schedule.build.v1]
        Files[Scoped file prototypes]
        Registry --> Date
        Registry --> Schedule
        Registry --> Files
    end

    UI -->|JSON over loopback| Routes
    Queue --> Text
    Queue --> Vision
    Policy -->|Bearer token over loopback| Registry
```

Browser data never needs to leave the machine. The active runtime contains no general shell, arbitrary Python, unrestricted filesystem, public deployment, or external-action endpoint.

## Brain-dump reconciliation

The model proposes structure; deterministic code decides whether date semantics are safe enough to retain.

```mermaid
flowchart TD
    A[Original brain dump] --> B[Ollama structured extraction]
    B --> C{Local schema valid?}
    C -- No --> D[Correction prompt]
    D --> E{Fewer than two retries?}
    E -- Yes --> B
    E -- No --> X[Typed INVALID_OUTPUT]
    C -- Yes --> F[Match original deadline wording to task]
    F --> G{Absolute ISO deadline?}
    G -- Yes --> H[Use explicit absolute value]
    G -- No --> I[datetime.resolve.v1]
    I --> J{Supported phrase?}
    J -- Yes --> K[Use deterministic interpretation]
    J -- No --> L[Remove unverified dueDate and add warning]
    H --> M[Confirmation preview]
    K --> M
    L --> M
```

This prevents a small model from converting an unsupported phrase such as “in two weeks” into an apparently valid date that bypasses deterministic validation.

## Deterministic planning

```mermaid
sequenceDiagram
    actor User
    participant UI
    participant Node
    participant Scheduler as schedule.build.v1
    participant Model as Ollama

    User->>UI: Auto-plan day
    UI->>Node: Tasks and estimates
    Node->>Scheduler: Deadlines, urgency, hours, breaks
    Scheduler-->>Node: Feasible blocks and unscheduled IDs
    Node->>Model: Explain immutable blocks
    alt Explanation valid
        Model-->>Node: Same blocks with advice
    else Model unavailable or invalid
        Node->>Node: Keep deterministic advice
    end
    Node-->>UI: Blocks and overflow warnings
```

Ollama cannot change the scheduler's task IDs, titles, ordering, or time ranges. Work that does not fit is reported rather than silently omitted.

## Inference queue and cancellation

```mermaid
stateDiagram-v2
    [*] --> Waiting
    Waiting --> Cancelled: Client aborts before execution
    Waiting --> Running: Queue reaches request
    Running --> Completed: Valid response
    Running --> Correcting: Invalid structured response
    Correcting --> Running: Retry at most twice
    Correcting --> Failed: Retry budget exhausted
    Running --> Cancelled: Client disconnects
    Running --> Failed: Missing model, timeout, or Ollama failure
    Completed --> [*]
    Cancelled --> [*]
    Failed --> [*]
```

Only one inference reaches Ollama at a time. Daily briefs are explicit user actions, cache successful results for the day, and provide a visible cancel control.

## Data ownership

```mermaid
flowchart LR
    subgraph Persistent[Browser-persistent]
        Tasks[Tasks and completed history]
        Habits[Habits and streaks]
        Plans[Schedules and drafts]
        Focus[Focus and sprint history]
        Brief[Daily brief cache]
    end

    subgraph Process[Process-memory only]
        Q[Inference queue state]
        D[Last privacy-safe diagnostic]
    end

    subgraph External[Locally installed services]
        O[Ollama models]
        P[Optional Python tools]
    end
```

The model name, digest, prompt version, latency, and outcome may be logged. Prompts, task content, tokens, file contents, and personal data are excluded from diagnostic logs.

## Capability failure behavior

```mermaid
flowchart TD
    R[User requests capability] --> S{Capability installed and configured?}
    S -- No --> U[Visible unavailable state and typed error]
    S -- Yes --> V{Input passes local validation?}
    V -- No --> W[Reject before execution]
    V -- Yes --> X{Sensitive read or external effect?}
    X -- Yes --> Y[Require exact per-call approval]
    X -- No --> Z[Execute registered local operation]
    Y --> Z
    Z --> O[Validate typed output and provenance]
```

The current product exposes automatic local-compute helpers. File tools remain low-level prototypes and are shown as unavailable in the product until their picker, preview, and approval UX exists.

## Active HTTP surface

| Route | Responsibility |
|---|---|
| `GET /api/ai/status` | Ollama models, queue, diagnostics, and local tool availability. |
| `POST /api/ai/parse` | Structured task extraction and deterministic deadline reconciliation. |
| `POST /api/ai/parse-image` | Optional validated local vision extraction. |
| `POST /api/ai/execute` | Local draft generation. |
| `POST /api/ai/breakdown` | Schema-constrained subtask generation. |
| `POST /api/ai/schedule` | Deterministic planning with optional model explanation. |
| `POST /api/ai/agent` | Bounded validated action proposals. |
| `GET /api/tools/capabilities` | Registered optional tool status. |
| `POST /api/tools/execute` | Node-governed registered tool execution. |

All active server routes bind to `127.0.0.1`. Snapback endpoints are not active; their future design is isolated in [FUTURE_SNAPBACK.md](FUTURE_SNAPBACK.md).
