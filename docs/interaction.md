# Interaction

`Interaction` is the only way a run reaches the user: every question and every value to show goes through it. The
caller passes one to `taskop.run(target, { interaction })`; the core never reads stdin or opens a prompt itself, so the same
run works in a terminal, without one, in a test or behind another frontend.

```mermaid
sequenceDiagram
    participant Code as task / runner
    participant Queue as interaction queue
    participant Bus as event bus
    participant Port as Interaction (frontend)

    Code->>Queue: ask(ctx).confirm({ message })
    Queue->>Queue: wait for earlier questions
    Queue->>Bus: interaction.requested (kind, message, reason, host, task)
    Queue->>Port: confirm(request)
    Port-->>Queue: answer (or rejects)
    Queue->>Bus: interaction.resolved
    Queue-->>Code: answer
```

## Who asks

| Source | Kind | `context.reason` |
|---|---|---|
| A `dangerous` task before it runs ([runner.md](runner.md#modes)) | `confirm` | the task's `dangerous` text |
| `mode.step` before every task run | `select`: run / skip / abort | `step` |
| `ask(ctx)` in tasks and deferred actions — user code and operations (e.g. `file(ctx).pick`) | any | the caller's `reason`, if given |
| `reboot(ctx)` before rebooting | `confirm` (through `ask`) | — |
| `log(ctx).values` with values to copy | `values` (the port's `showValues`) | — |

Hosts chosen at run time (`chooseFrom`) are not an `Interaction` question: the plan reports them in `Plan.hostChoice`,
and the frontend asks before the run starts ([cli.md](cli.md#the-terminal)).

## Asking from a task

```ts
import { ask } from 'taskop-core';

if (await ask(ctx).confirm({ message: 'Drop the old database?', nonInteractiveHint: 'set the dropOldDatabase var' })) {
	// …
}
```

`ask(ctx)` works in task and deferred contexts (a preflight check can't ask): `isInteractive`, `confirm`, `select`,
`multiselect`, `text`, `password` (returns a `SecretValue`). Each takes the request fields below without `context` and
`signal` — the context fills them in (`ctx.signal`, the host and the task) — plus an optional `reason`. Plain strings
are fine for `message`; the packages pass coded texts
([events-and-reporting.md](events-and-reporting.md#the-text-contract)). When nobody can answer, a question fails the
task with `InteractionRequiredError` and its `nonInteractiveHint` — what to do instead (confirm in advance, set a var);
check `ask(ctx).isInteractive` first to fall back to a default or a var instead. For `log(ctx)`, which shows values
through the same port, see [context-and-primitives.md](context-and-primitives.md#log-and-ask).

## The port

```ts
interface Interaction {
	readonly isInteractive: boolean;
	confirm(request): Promise<boolean>;
	select(request): Promise<Value>;
	multiselect(request): Promise<Value[]>;
	password(request): Promise<string>;
	text(request): Promise<string>;
	showValues(request): Promise<void>;
}
```

Types: [`services/interaction/interaction.types.ts`](../packages/taskop-core/src/services/interaction/interaction.types.ts).

- **Every request** has a `message` (`TaskopText`: a plain string from user code, a coded text from the packages), a
  `context` (`hostName`, `taskId`, `reason` — where the question comes from and why), an optional `nonInteractiveHint`
  (what replaces the answer when nobody can be asked, e.g. "set the `confirmDrop` var") and a `signal`.
- **Per kind:** `select` has `options` (`value`, `label`, `hint`) and `transient` (erase it once answered);
  `multiselect` adds `initialValues` and `required`; `text` has `placeholder`, `initialValue` and `validate` (a message
  for an unacceptable answer, then the question is asked again); `showValues` has `values` (`label`, `value`,
  `secret`) — not a question, nothing is answered.
- **Secrets.** `ask(ctx).password` passes the answer through `maskSecret` and returns a `SecretValue`. Secret values
  of `showValues` go only to the port: the `log.values` event has them masked ([secrets.md](secrets.md#masking)).

## The queue

The runner wraps the port in a queue
([`services/interaction/interaction-queue.ts`](../packages/taskop-core/src/services/interaction/interaction-queue.ts)):

- questions are asked one at a time, in the order they came, so a frontend never shows two at once;
- each is reported as `interaction.requested` (kind, message, reason, host, task — never the answer) and
  `interaction.resolved`; `RunState.pendingInteraction` holds the open one, so a reporter can pause its live view
  while a prompt is on screen;
- a question whose `signal` aborted while waiting (the run was aborted, its task ended) is dropped; an open one should
  close, rejecting with the signal's reason. `ask` passes `ctx.signal`; the core's own questions pass the run's signal.

## Implementations

- `nonInteractive({ yes })` (core) — nobody to ask: a confirmation is `true` with `yes` (dangerous tasks and
  `ask(ctx).confirm` alike), every other request rejects with `InteractionRequiredError` carrying the request's
  `nonInteractiveHint` or a default one. `showValues` rejects too: the output may be a file or a pipe, where a secret
  would outlive the run. `log(ctx).values` calls it without a terminal only when there are secret values, so plain values
  are shown through the `log.values` event and secret ones fail the task.
- `scriptedInteraction(answers)` (`/testing`) — answers from a list ([testing.md](testing.md)).
- A frontend's own implementation: the CLI's terminal prompts ([cli.md](cli.md#the-terminal)). Another frontend — a
  web UI, a chat bot — implements the same seven members, renders `message` like any other text and should honor
  `signal`.
