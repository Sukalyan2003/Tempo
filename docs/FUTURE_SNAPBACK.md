# Future Snapback integration

> Status: design-only future work. Tempo's portfolio MVP contains no Snapback UI, polling, interoperability routes, token configuration, or runtime dependency. Do not present this document as an implemented feature.

## Why it is deferred

Tempo is useful as a standalone local-first priority assistant. Snapback is useful as a standalone intervention and focus runtime. Their integration crosses authentication, durable delivery, conflict handling, offline replay, version negotiation, and two separately owned data models. Shipping a partial in-memory bridge would make the MVP less honest and less reliable, so integration remains outside the active product until the contract and both connectors can be tested end to end.

## Domain boundary

- Tempo owns tasks, priorities, deadlines, schedules, drafts, and task completion.
- Snapback owns interventions, distraction blocking, resurfacing, and focus runtime.
- Neither application reads or writes the other's internal storage.
- Either application must remain fully usable when the other is absent.
- Only explicitly opted-in Tempo tasks may cross the boundary.
- Tempo shares a small `nextAction`, not its complete internal task object.

```mermaid
flowchart LR
    subgraph T[Tempo process]
        TD[Tempo domain]
        TA[Interop adapter]
        TS[(Durable outbox and inbox)]
        TD <--> TA
        TA <--> TS
    end

    subgraph P[Versioned loopback protocol]
        API[Authenticated /api/interop/v1]
    end

    subgraph S[Snapback runtime]
        SC[TempoConnector]
        SQ[(Cached snapshots and outcome queue)]
        SD[Snapback domain]
        SC <--> SQ
        SC <--> SD
    end

    TA <--> API
    API <--> SC
```

## Connector architecture

Snapback should own the connector abstraction because it decides where interventions and focus commands are routed.

```ts
interface SnapbackConnector {
  id: string;
  capabilities(): string[];
  connect(): Promise<ConnectionStatus>;
  pullCommands(cursor?: string): Promise<CommandBatch>;
  pushOutcomes(outcomes: IntegrationOutcome[]): Promise<void>;
  disconnect(): Promise<void>;
}
```

Planned connectors:

- `TempoConnector`: primary versioned loopback integration.
- `LegacyWindowsConnector`: adapter around the frozen Windows-daemon protocol.
- Connector registry: resolves one owner per capability and prevents duplicate actions when connectors overlap.

The legacy daemon should be disabled by default for new installations. Its protocol receives only security and correctness fixes; new Tempo behavior must never depend on it.

## Proposed protocol surface

Tempo should own the authoritative OpenAPI contract when implementation resumes.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/interop/v1/hello` | Negotiate protocol version and implemented capabilities. |
| `GET` | `/api/interop/v1/tasks` | Read opted-in task snapshots with a monotonic revision. |
| `GET` | `/api/interop/v1/commands?after=<cursor>` | Read queued commands after an opaque cursor. |
| `POST` | `/api/interop/v1/commands/ack` | Acknowledge applied or explicitly rejected commands. |
| `POST` | `/api/interop/v1/outcomes` | Submit idempotent Snapback outcomes for Tempo to apply. |

Candidate capabilities:

- `tasks.read`
- `tasks.complete`
- `creative.snooze`
- `focus.start`
- `focus.stop`
- `focus.status`

The handshake must advertise only capabilities that are implemented and tested in that build. Unknown capabilities are ignored. Unsupported commands remain unacknowledged with a typed error.

Versioning rules:

- `/v1` permits additive optional fields only.
- Breaking request, response, or semantic changes require `/v2`.
- Snapshots carry monotonic revisions.
- Commands and outcomes carry immutable IDs and idempotency keys.
- Queue cursors are opaque; consumers must not derive meaning from them.
- Replayed outcomes must be safe and have the same result as the original delivery.

## Pairing and connection security

- Bind every interoperability endpoint to loopback.
- Generate a high-entropy integration token outside the repository.
- Use one-time pairing to place the token in Firefox extension storage.
- Send the token only in the `Authorization` header, never in a URL.
- Never log tokens, complete task objects, personal content, or file contents.
- Apply request-size limits, schema validation, rate limits, timeouts, and retry backoff.
- Support token rotation and immediate invalidation of the previous token.
- Keep browser-origin routes separate from external connector routes.

```mermaid
sequenceDiagram
    actor U as User
    participant T as Tempo
    participant E as Snapback extension
    participant X as Extension storage

    U->>T: Request one-time pairing code
    T-->>U: Short-lived code
    U->>E: Enter pairing code
    E->>T: Exchange code over loopback
    T-->>E: Integration token and capabilities
    E->>X: Store token
    E->>T: Authenticated hello
    T-->>E: Version and implemented capabilities
```

## Task and outcome behavior

- Tempo tasks require explicit per-task Snapback opt-in.
- External task IDs use the namespace `tempo:<id>`.
- Snapback may show opted-in tasks alongside native creative items.
- `Done` emits `task.completed` with an idempotency key.
- Snooze changes Snapback resurfacing only; it does not change Tempo's deadline.
- Focus completion does not automatically complete a task.
- Snapback queues outcomes while Tempo is unavailable.
- Tempo durably applies and acknowledges outcomes after reconnect.

```mermaid
sequenceDiagram
    participant T as Tempo
    participant C as TempoConnector
    participant S as Snapback

    C->>T: GET tasks at revision N
    T-->>C: Opted-in snapshots at revision N+1
    C->>S: Cache snapshots
    S->>S: Surface tempo:task-123
    S->>C: Queue task.completed outcome
    C->>T: POST outcome with idempotency key
    T->>T: Apply once in durable transaction
    T-->>C: Accepted and acknowledged
    C->>S: Remove queued outcome
```

## Required persistence

The prototype used process memory and therefore cannot be restored as production behavior unchanged. A future implementation needs durable local storage for:

- task snapshot revision;
- command outbox;
- acknowledged command IDs;
- outcome inbox;
- applied idempotency keys;
- pairing state and token metadata;
- cursor checkpoints and retry timestamps.

The application must recover correctly after a crash between applying an outcome and returning its acknowledgement.

```mermaid
stateDiagram-v2
    [*] --> Queued
    Queued --> Delivering
    Delivering --> Queued: Timeout or Tempo offline
    Delivering --> Applied: Tempo commits outcome
    Applied --> Acknowledged: Connector receives acknowledgement
    Acknowledged --> [*]
    Applied --> Applied: Duplicate idempotency key
```

## Implementation sequence

1. Recreate the OpenAPI contract as a draft and write conformance tests first.
2. Add durable Tempo inbox/outbox storage and idempotent transactions.
3. Implement only `tasks.read` and `tasks.complete`; advertise only those capabilities.
4. Add pairing, token rotation, request limits, and security tests.
5. Implement Snapback's `TempoConnector`, offline cache, and replay queue.
6. Test both applications independently and together before adding focus commands.
7. Add `creative.snooze`, then focus start/stop/status one capability at a time.
8. Add the legacy connector and registry only after duplicate-action tests exist.

## Acceptance matrix

- Tempo alone.
- Snapback alone.
- Both connected without the Windows daemon.
- Legacy daemon without Tempo.
- Both connectors active without duplicate actions.
- Either application upgraded before the other.
- Task completion while Tempo is closed.
- Outcome replay after reconnect and after a crash.
- Duplicate outcome delivery.
- Unsupported protocol version.
- Missing and unknown capabilities.
- Invalid, expired, and rotated pairing tokens.
- Rate limiting and retry backoff.

## Historical prototype recovery

The prototype remains available in reachable Git history:

| Commit | Preserved work |
|---|---|
| `0311bad` | `server/interop.ts` and the original v1 OpenAPI contract. |
| `bf71826` | Express route wiring for AI, tools, and interoperability. |
| `0121e3b` | Task opt-in UI, snapshot synchronization, and outcome polling. |

Inspect individual artifacts without restoring them:

```bash
git show 0311bad:server/interop.ts
git show 0311bad:contracts/tempo-interop-v1.openapi.yaml
git show 0121e3b:src/components/TaskCard.tsx
git log -S snapbackEnabled --oneline -- src
```

Do not blindly cherry-pick the historical commits: they also contain adjacent AI/server changes, the storage is in-memory, and the handshake advertised unimplemented focus and snooze capabilities. Use the contract and code as design evidence, then reimplement against the acceptance criteria above.
