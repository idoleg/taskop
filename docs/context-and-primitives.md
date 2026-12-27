# Contexts and primitives

Task code gets a context (`ctx`) and does everything through functions that take it: core **primitives** (`remote`,
`ensure`, `log`, …) and **operations** built on them (`file(ctx)`, `apt(ctx)`). The context holds only data; the
services behind it (transport, events, masker, …) are bound to it inside the core, and task code never sees them.

## Contexts

| Context | `kind` | Where | Fields besides `mode` and `signal` |
|---|---|---|---|
| `RunContext` | `run` | a preflight check's `run` | `vars` |
| `PreflightContext` | `preflight` | a preflight check's `host` | `host`, `vars` |
| `TaskContext` | `task` | a task's `run` | `host`, `vars`, `taskId` |
| `DeferredActionContext` | `deferred` | a deferred action's `run` | `host`, `vars`, `actionName` |

Every context has `mode` (the `RunMode`) and `signal`. `ctx.host` is `{ name, connection, bootstrapConnection? }`:
`connection` (`{ host, port, user?, become }`) is always the regular connection as resolved for this run, and
`bootstrapConnection` is what a `mode.bootstrap` run connected with (absent otherwise, or when it changes nothing). Where
commands go right now is `connection(ctx).current()`: it changes during a task. The config directory is not a context
field but a run service, which is why paths go through `localPath(ctx, value)`. Var functions get `VarsContext`
(`RunContext` without `vars`) and `HostVarsContext` (adds `host`) — see [config.md](config.md#vars).

Primitives declare the contexts they accept with unions: `AnyContext` (all four), `HostContext` (preflight, task,
deferred), `ChangeContext` (task, deferred — where the host may be changed). So `ask` or `ensure` in a preflight check is
a type error, not a runtime surprise. Types: [`context/context.types.ts`](../packages/taskop-core/src/context/context.types.ts).

A context lives as long as its work: a task context ends when the task does, a preflight context when its check does.

### `ctx.signal` and work without `await`

- In `RunContext` it is the run signal: the `signal` passed to `taskop.run` (Ctrl+C in the CLI), abort in
  `mode.step`.
- In a host context it is the context's own signal: aborted with the run, and also when the context ends, with a
  `ContextExpiredError` as the reason ([`context/context-registry.ts`](../packages/taskop-core/src/context/context-registry.ts)).

Pass `ctx.signal` to your own long work (`fetch`, timers) so it stops with the task; commands started through
primitives already stop with it. Two cases of work that outlives its task are treated differently:

- **Aborted by the signal.** Work started without `await` is stopped by `ctx.signal` when the task ends, and rejects
  with the `ContextExpiredError` in its cause chain. Through the facade such a rejection is not a crash: it becomes a
  `warn` log `core.context.abandoned-work` naming the host and task
  ([`facade/none/abandoned-rejections.ts`](../packages/taskop-core/src/facade/none/abandoned-rejections.ts),
  [`context/report-abandoned-work.ts`](../packages/taskop-core/src/context/report-abandoned-work.ts)).
- **A primitive called after the context ended** (a late timer calling `remote(ctx)`) throws `ContextExpiredError`
  (`core.context.expired`) itself. That is a bug in task code and stays a normal unhandled rejection, handled by Node's
  `--unhandled-rejections` mode like any other.

Without the facade (`runTestTask`, `startRun` directly) both are plain unhandled rejections.

## Primitives

A primitive is a function that takes a context. Inside the core, `definePrimitive` (memoized per context: `log(ctx)`
returns the same object every time) and `definePrimitiveFunction` (an action with arguments) bind the context's services
([`primitives/define-primitive.ts`](../packages/taskop-core/src/primitives/define-primitive.ts)). They are not exported: user
code calls the primitives directly or builds its own operations over them
([overview.md](overview.md#your-own-commands-and-operations)).

Why primitives are separate: only primitives reach the services (the transport, the event bus,
the masker), so masking, check mode and step events hold for any code built on top of them, whoever wrote it. The
built-in operations live in a separate package to prove that the public API is enough. A context carries data, and
actions are imported functions: there is no dependency injection container, and one operation using another is a plain
call.

| Primitive | Context | What it does |
|---|---|---|
| `` remote(ctx, options?)`…` ``, `remote(ctx, options?)([…])` | host | A command on the host: a template or an array of words. |
| `` local(ctx, options?)`…` ``, `local(ctx, options?)([…])` | any (changing commands: task/deferred only) | The same on the machine running `taskop`. |
| `invoke(ctx, command, args, options?)` | host / change | Runs a shell-layer command: builds, runs, parses. |
| `ensure(ctx, { name, check, apply, diff? })` | change | The base of idempotent steps. |
| `facts(ctx)` | host | Facts about the host: OS, arch, memory, network, docker, … |
| `defer(ctx, action, payload?)` | task | Requests a deferred action. |
| `runMemo(ctx)`, `hostMemo(ctx)` | any / host | Caches for the run, and for one host in the run. |
| `log(ctx)` | any | Messages, tables, dumps, values. |
| `ask(ctx)` | change | Questions through the `Interaction` port. |
| `reboot(ctx)`, `rebootStatus(ctx)` | change / host | Reboot and wait; see [execution-and-transports.md](execution-and-transports.md#reboot). |
| `connection(ctx)` | change | `current()`; `useRegular()` switches from the bootstrap connection to the regular one. |
| `download(ctx, …)`, `rsync(ctx, …)` | change / host | File transfer, see [execution-and-transports.md](execution-and-transports.md#file-transfer). |
| `programs(ctx)` | host | `has(name)`, `require(names, { by })` — programs on the host. |
| `maskSecret(ctx, value)`, `localPath(ctx, value)` | any | A `SecretValue`; a path relative to the config directory. |

The exact options are in the JSDoc and types in each [`primitives/`](../packages/taskop-core/src/primitives) folder; how
commands run is in [execution-and-transports.md](execution-and-transports.md).

## Steps

Everything that touches a host is a **step**: a command, an `ensure`, a transfer, a reboot. A step emits
`step.started`/`step.finished` (commands also `command.*`), returns a `StepResult` and fails the task by throwing.

```ts
type StepStatus = 'ok' | 'changed' | 'skipped' | 'failed' | 'would-change';
interface StepResult { status: StepStatus; changed: boolean; ignored?: boolean; diff?: StructuredPatch }
```

- `ok` — nothing to do (a command whose `creates`/`removes`/`unless` guard held is `ok` with `executed: false`);
  `changed` — done; `would-change` — check mode stopped it; `skipped` — not run (a declined reboot); `failed` with
  `ignoreErrors: true` — recorded, not thrown (`ignored: true`).
- A task's status is the worst status of its steps: `skipped < ok < would-change < changed < failed`
  ([`execution/step-status.ts`](../packages/taskop-core/src/execution/step-status.ts)).
- A command without `readOnly` counts as `changed` when it runs and is not run at all in check mode; a `readOnly` one
  runs in every mode, preflight included, and is `ok`.

## Idempotency and `ensure`

Tasks are not required to be idempotent. Where it pays off, `ensure(ctx, { name, check, apply, diff?, ignoreErrors? })`
gives one vocabulary for "check, then change", and check mode and diffs come with it
([`primitives/ensure/ensure.ts`](../packages/taskop-core/src/primitives/ensure/ensure.ts)):

```ts
import { structuredPatch } from 'diff';
import { ensure, invoke, remote } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { readFile } from 'taskop-shell';

const LocalePath = '/etc/default/locale';

export const defaultLocale = async (ctx: ChangeContext, locale: string): Promise<StepResult> => {
	const wanted = `LANG=${locale}\n`;
	let current = '';

	return ensure(ctx, {
		name: `default locale ${locale}`,
		// readFile is a read-only command: it runs in check mode too
		check: async () => {
			current = (await invoke(ctx, readFile, LocalePath, { quiet: true })) ?? '';

			return current === wanted;
		},
		// only with mode.diff; `current` is what check read
		diff: async () => structuredPatch(LocalePath, LocalePath, current, wanted),
		apply: async () => {
			await remote(ctx)`localectl set-locale LANG=${locale}`;
		},
	});
};
```

### The flow

1. `check()` runs. `true` — the state is already right: `ok`, and nothing else is called.
2. With `mode.diff` and a `diff` given, `diff()` runs while the old state is still there; its patch goes on the step,
   in check mode as well as in a real run. `undefined` means no diff.
3. In check mode: `would-change` (with the patch), and `apply` is not called.
4. `apply()` runs. It returns `false` — it turned out nothing had to change (`docker compose up` recreated nothing):
   `ok`; anything else — `changed` (with the patch).

There is no second `check` after `apply`: `ensure` trusts `apply`, and the next run's `check` is what shows it worked.
An error thrown by `check`, `diff` or `apply` fails the step and the task; with `ignoreErrors: true` the step is
`failed` with `ignored: true`, a warning is logged and the task goes on.

The whole `ensure` is one step named `name`. Commands inside `check` and `apply` are steps nested under it, but a task's
status counts only top-level steps: the result of `ensure` is what counts (`apply` returning `false` makes it `ok`
whatever its commands did). The CLI's console shows changing nested commands under the step, and read-only ones only
in verbose mode ([cli.md](cli.md)).

Variables set in `check` are there for `diff` and `apply`, since they run after it: read the state once in `check` and
reuse it, as the example does with `current`.

[`examples/files-and-ensure`](../examples/files-and-ensure/README.md) is a runnable example: an operation of its own
over `ensure` next to the built-in file operations, with real output of `--check --diff`, a run and a repeat run.
[how-to.md](how-to.md#5-your-own-operation) builds the same operation step by step.

### Check mode

`mode.check` is a dry run of the whole task, not only of `ensure`:

- `check` always runs, and read-only commands inside it — `remote(ctx, { readOnly: true })`, a `defineCommand` with
  `readOnly: true` — run for real, so the report is accurate;
- `apply` never runs;
- a command without `readOnly` does not run anywhere in check mode, inside `ensure` or outside it: it is reported as
  `would-change`, `remote` returns `executed: false` with empty output, `invoke` returns `{ executed: false }` without a
  `result`;
- other primitives (`download`, `rsync`, `reboot`) have their own rules, described in [runner.md](runner.md#modes).

So a task's code runs as usual in check mode, and only the changes are cut off. A result is `would-change` with
`changed: false`, so `if (result.changed) defer(…)` requests nothing for a change that didn't happen. See
[`examples/files-and-ensure`](../examples/files-and-ensure/README.md#running-it) for a check run, a real one and a
repeat one side by side.

### Diffs

A diff is a `StructuredPatch` from the [`diff`](https://www.npmjs.com/package/diff) package, computed only with
`mode.diff`: it is on the `StepResult` and on `step.finished`, and the CLI prints it under its step. It exists only where
a step can say what it changes:

- the `diff` of your `ensure` — build it with `structuredPatch` (`diff` in your own dependencies) or anything that
  returns the same shape; it can describe anything as lines, not only files;
- `file(ctx).content` — the old content against the new one (a new file against empty); the old content is read only
  when the diff is asked for;
- `file(ctx).line` and `file(ctx).block` — the file before and after the edit; `file(ctx).tree` — per file;
- `ufw(ctx).rules` — the rules it adds or deletes and the default policies it changes, as lines.

Commands, `apt`, `systemd` and the rest have no diff: the step's name and status say what changes. The diffs of
`content`, `line`, `block`, `tree` and of an `ensure` of your own, as the console prints them, are shown in
[`examples/files-and-ensure`](../examples/files-and-ensure/README.md#1-preview---check---diff).

### How the built-in operations use it

Every changing method of the built-in operations is one or more `ensure` steps of the same shape: the state is read
with quiet read-only commands (in `check` or just before the step) and kept, `diff` (where there is one) compares it with the wanted
state, and `apply` changes only what differs. `apt(ctx).packages` remembers in `check` which packages are missing and
installs only those ([`apt/packages/packages.method.ts`](../packages/taskop-operations/src/apt/packages/packages.method.ts));
`file(ctx).content` compares sha256, mode and owner and writes atomically through a temporary file
([`file/content/content.method.ts`](../packages/taskop-operations/src/file/content/content.method.ts));
`timezone(ctx).set` reads `timedatectl show` and runs `timedatectl set-timezone` only when the zone differs
([`timezone/set/set.method.ts`](../packages/taskop-operations/src/timezone/set/set.method.ts)). Operations that
compare many things at once (`ufw(ctx).rules`, `file(ctx).tree`) read the whole state up front and make one `ensure` per
difference (rules, files) with a `check` that returns `false`: the step is there to report the change, carry its diff and skip `apply`
in check mode.

Commands have lighter guards: `creates`, `removes` (a path) and `unless` (a read-only check command) skip the command
when the state is already there; such a skipped command is `ok` with `executed: false`.

### Common mistakes

- **An `apply` that isn't safe to repeat.** `apply` runs whenever `check` says no, also after a run that failed
  halfway. `echo 'line' >> file` appends again every time `check` misses it; write the whole value
  (`file(ctx).content`, a `set` command) or make `check` look at exactly what `apply` writes.
- **A `check` that changes something.** `check` runs in check mode and on every run. Changing commands inside it don't
  run in check mode, but anything else it does (local files, an API call) happens in a dry run too. Keep `check` to
  reading.
- **A reading command without `readOnly`.** In check mode it doesn't run, so `check` reads empty output (or
  `{ executed: false }` from `invoke`), usually decides the state is missing, and reports `would-change` for a host
  that is already right; in a real run it is shown as a changing command every time. Mark it `readOnly`.
- **A changing command marked `readOnly`** to make it run in `check`: it then runs in check mode and in preflight, and
  is reported `ok`.
- **Reacting to `status !== 'ok'` instead of `changed`**: in check mode that is `would-change`, and the reaction
  (`defer` of a restart) is requested for a change that wasn't made.

## Operations

An operation is a reusable API over primitives: `defineOperation(factory)` returns a function that takes a context,
memoized per context (`file(ctx)` is the same object within a task).

```ts
import { defineOperation } from 'taskop-core';

export const hostname = defineOperation((ctx): HostnameApi => ({
	set: async (name) => hostnameSet(ctx, name),
}));
```

The context type defaults to `ChangeContext`; a read-only operation may declare `HostContext` or `AnyContext`. An
ended context throws `ContextExpiredError`. The second argument copies extra properties onto the function (secret
sources use it for `key`, `template`, `name`). Operations see only the public API of the core and the shell layer,
under the same rules as user code ([`context/define-operation.ts`](../packages/taskop-core/src/context/define-operation.ts)). The
built-in ones are listed in the [operations reference](../packages/taskop-operations/REFERENCE.md).

## Facts

`facts(ctx)` returns `HostFacts`: `os` (`id`, `versionId`, `versionCodename`), `arch`, `hostname`, `kernel`, `user`,
`cpus`, `memory`, `virtualization`, `model`, `network` and `privateIps`, `timezone`, `rootFs`, `docker`
([`primitives/facts/facts.types.ts`](../packages/taskop-core/src/primitives/facts/facts.types.ts)). They are gathered on first
use by a set of read-only commands run in parallel and cached in `hostMemo` for the rest of the run; missing parts are
`null`. `taskop.facts` returns them without a run.

## Deferred actions

A deferred action runs once per host after all its task runs, with every payload collected by `defer` during the run —
"restart nginx once if any task changed its config":

```ts
import { defer, defineDeferredAction, log } from 'taskop-core';
import { systemd } from 'taskop-operations';

export const reloadNginx = defineDeferredAction<string>({
	name: 'reload-nginx',
	run: async (ctx, sites) => {
		log(ctx).info(`reloading for ${sites.join(', ')}`);
		await systemd(ctx).restart('nginx');
	},
});

// in a task
if (result.changed) {
	defer(ctx, reloadNginx, 'app');
}
```

`defer` works only in a task; repeated requests collect payloads, and the first one emits `deferred.requested`
([`context/deferred-queue.ts`](../packages/taskop-core/src/context/deferred-queue.ts)). When actions run, in which order and
when they are skipped is described in [runner.md](runner.md#deferred-actions). In
[`examples/server-baseline`](../examples/server-baseline/src/restart-ssh.ts), a changed sshd drop-in defers a restart
that runs `sshd -t` first, so a config sshd can't read never stops it.

## Caches

`runMemo(ctx)` (any context) and `hostMemo(ctx)` (host contexts) give a `MemoStore` — `has`, `get`, `set`,
`getOrSet(key, factory)`, `delete` — keyed by anything, usually a `symbol`. The first lives for the run, the second for
one host in the run. Operations use them to check something once ("is `op` signed in", facts).

## `log` and `ask`

`log(ctx)`: `debug`/`info`/`warn(text)`, `table({ columns, rows, title?, level? })`, `dump(value, { title?, level? })`
(depth, item count and string length are capped), `values(message, [{ label, value, secret? }])` — values the user must
see or copy (a key pair, a token). A `secret: true` value goes only to an interactive `Interaction` (`showValues`) and is
masked in the event; with a non-interactive one it is an `InteractionRequiredError`.

`ask(ctx)` asks the user through the `Interaction` (task and deferred contexts only): its members, their fields and
what happens when nobody can answer are in [interaction.md](interaction.md#asking-from-a-task).

`log` and `ask` texts are `TaskopText`: user code passes plain strings, which reach the reporter unchanged; the core and
the operations pass coded texts (`{ code, params }`) that a frontend renders
([events-and-reporting.md](events-and-reporting.md#the-text-contract)). Registered secrets in them are masked in the
events; the `Interaction` gets the texts as they are ([secrets.md](secrets.md#how-secrets-leak)).
