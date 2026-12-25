# Events and reporting

The core never prints and never prompts. Everything that happens in a run is an **event**, and everything that needs an
answer goes through the **`Interaction`** port; output and prompts belong to a frontend (the CLI's are in
[cli.md](cli.md#output)). This keeps the core usable from any frontend and makes runs testable by their events.

## Events

Every event has `type`, `runId` and `timestamp`; events inside a host carry `hostName`, and inside a task or a
deferred action `taskId` or `actionName`. The types:

| Group | Events |
|---|---|
| run | `run.created`, `config.loaded`, `run.started` (request, plan, mode), `run.rejected`, `run.finished` (result) |
| hosts | `host.connecting`, `host.connected`, `host.failed`, `host.finished`, `host.reconnected`, `host.rebooting`, `host.rebooted` |
| preflight | `preflight.started`, `preflight.finished` |
| tasks | `task.started`, `task.finished`, `task.skipped` (with a reason) |
| steps | `step.started`, `step.finished` (status, diff) |
| commands | `command.started`, `command.output` (a line of stdout/stderr), `command.finished` |
| deferred | `deferred.requested`, `deferred.started`, `deferred.finished` |
| messages | `log`, `log.table`, `log.dump`, `log.values` |
| questions | `interaction.requested`, `interaction.resolved` |

Types: scope events and their vocabulary in [`services/events/event.types.ts`](../packages/taskop-core/src/services/events/event.types.ts),
run events in [`run-model/run-event.types.ts`](../packages/taskop-core/src/run-model/run-event.types.ts).

The bus ([`services/events/event-bus.ts`](../packages/taskop-core/src/services/events/event-bus.ts)) stamps `runId` and
`timestamp`, masks secrets ([secrets.md](secrets.md#masking)) and calls the listeners synchronously. A listener that
throws is reported as a `warn` log (`core.log.listener-failed`), and the run goes on. Primitives emit through a scope
bound to their context, which adds the host, task or action fields.

Events are data: they survive `structuredClone`, so they can cross a worker boundary or go to a file as they are.
`timestamp` is wall-clock time for display; durations (`durationMs`) come from the clock's monotonic time, so a clock
change during a run doesn't make them negative.
`RunHandle.subscribe` and `RunHandle.events` give one run's events, `Taskop.subscribe` the events of every run in a
session. `taskop.run` resolves once the run is created, so a subscriber added right after `await` sees `run.created`.

## RunState

`RunState` is the whole visible state of a run reduced from its events: `reduceRunState(state, event)`, starting from
`createRunState()` ([`run-model/run-state/`](../packages/taskop-core/src/run-model/run-state)). It holds the phase (`idle`,
`running`, `finished`, `rejected`), the plan and mode, preflight, each host with its tasks, steps and the tail of its
output (100 lines), active commands, local output, the pending question, the slowest steps and commands (top 5), and
the result or rejection. `findHost` and `findTask` read it. A frontend or a test reads the state of a run from it
instead of counting events itself; the CLI's console reporter takes its spinner and its summary from it.

## Interaction

Everything that needs an answer goes through the `Interaction` port, and each question is reported as
`interaction.requested` / `interaction.resolved` (never with the answer); `RunState.pendingInteraction` holds the
open one. Who asks, the port, the queue and its implementations are described in [interaction.md](interaction.md).

## Reporters

A reporter turns a run's events into output: it subscribes to a `RunHandle` (or `Taskop.subscribe`) and renders from
the events, from `RunState`, or both. The core has no reporters. Another frontend needs nothing but `subscribe`, which
returns the function that unsubscribes:

```ts
import { createRunState, reduceRunState } from 'taskop-core/client';

let state = createRunState();
const unsubscribe = run.subscribe((event) => {
	state = reduceRunState(state, event);
	output.write(`${JSON.stringify(event)}\n`);
});

try {
	await run.getResult();
} finally {
	unsubscribe();
}
```

The CLI wraps the same in its own `defineReporter`
([`taskop/src/reporters/define-reporter.ts`](../packages/taskop/src/reporters/define-reporter.ts)): a `setup` closure that
holds the reporter's state, `onEvent`, and a `dispose` function, which the code that created the reporter must call
when done, even after a failed run. Another tool can reuse it and both reporters from `taskop/reporters`
([the CLI README](../packages/taskop/README.md#package-entries)). The CLI has two reporters:

- **console** — the live view and a summary per host. It turns each event into lines and keeps its own small state for
  that (started commands, step depths); only the spinner and the summary are read from `RunState`;
- **log file** — NDJSON of the events as they came from the bus (already masked), one file per run, written
  synchronously so it is complete even if the process is killed. Text stays coded, so a log can be rendered later or in
  another language.

Their flags, the log directory and what the console shows are described in [cli.md](cli.md#output); their options,
layout and the rules for reporter code in the [CLI README](../packages/taskop/README.md).

## The text contract

Everything the core and the packages tell the user is a **code with parameters**, not an English sentence; the words
belong to the frontend (the CLI's catalogs: [cli.md](cli.md#messages)).

- `TaskopText = string | CodedText`, `CodedText = { code, params }`
  ([`taskop-shell/src/errors/`](../packages/taskop-shell/src/errors)). Codes are namespaced by package: `shell.*`, `core.*`,
  `operations.*`, `cli.*`.
- Errors are `TaskopError<Code, Details>`: `message` is the code, `details` are the params, `cause` chains the
  original error. `isTaskopError`, `isCodedText` and `errorText(error)` read them. Packages keep typed maps of their
  codes (`ShellErrorDetails`, `CoreErrorDetails` and `CoreTextParams` in
  [`shared/core-codes.types.ts`](../packages/taskop-core/src/shared/core-codes.types.ts), `OperationsErrorDetails`,
  `OperationsTextParams`), so a wrong param is a compile error.
- Errors cross the event boundary as `SerializedError` (`name`, `message`, `code`, `details`, `cause`); the facade's
  `serializeTaskopError`/`deserializeTaskopError` keep the code and details.
- User code passes plain strings to `log`, `ask` and its own errors; only the packages use codes.
- Params and details are masked like the rest of an event ([secrets.md](secrets.md#masking)).
