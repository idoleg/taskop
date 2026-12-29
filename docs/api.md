# The API for writing tasks

The shape of the API you meet inside `run(ctx)`: what `ctx` is, the three ways calls look, and what they return. The
details of each piece are in [context-and-primitives.md](context-and-primitives.md); the exact signatures are in the
[operations reference](../packages/taskop-operations/REFERENCE.md), the [commands reference](../packages/taskop-shell/REFERENCE.md)
and the JSDoc of [`taskop-core`](../packages/taskop-core/src/primitives).

## `ctx`

Every function you write for a run gets a context: a task's `run(ctx)`, a preflight check, a deferred action. It is a
plain object with data only:

- `ctx.mode` — the `RunMode` of the run: `mode.check` (a dry run), `mode.diff` and the rest ([runner.md](runner.md#modes));
- `ctx.signal` — aborted with the run and when this task (check, action) ends;
- `ctx.vars` — the resolved vars;
- in host contexts, `ctx.host` (`name`, `connection`); a task also has `taskId`, a deferred action `actionName`.

A preflight check's `run` gets a `RunContext` — `mode`, `signal`, `vars`, no host; its `host` function gets a host
context.

The kinds of contexts and their fields are listed in
[the table in context-and-primitives.md](context-and-primitives.md#contexts).

**Why everything takes `ctx` first.** Task code never holds a connection, a logger or a global "current host". The
core binds its services to the context — the host's transport, the event scope of the task and its steps, the secret
masker, the signal, the mode — and every primitive looks them up from the `ctx` it gets. That gives:

- the same code on any host: `remote(ctx)` goes to the host of this context, and a task knows nothing about how it is
  reached (ssh, a jump host, `localHost`);
- events and masking for free: a command run through `ctx` is a step of this task in the report and the log, with
  registered secrets masked, whoever wrote the code (you, an operation, a helper of yours);
- cancellation: commands stop with `ctx.signal`, and a call through a context that has ended throws
  `ContextExpiredError` instead of reaching a host behind the run's back;
- tests: `runTestTask` gives the same task a context bound to a fake host ([testing.md](testing.md#testing-a-task)).

**What a context allows is a type.** A function says which contexts it accepts: `AnyContext` (all four), `HostContext`
(bound to a host: preflight, task, deferred), `ChangeContext` (may change the host: task, deferred). `ensure`, `ask` or
`file(ctx)` in a preflight check is a compile error; a read-only command works there, and so does `facts(ctx)` in
the check's `host` function.

## How calls look

| Shape | What | Examples |
|---|---|---|
| `name(ctx).method(…)` | operations, built-in and your own | `file(ctx).content({ … })`, `apt(ctx).packages(['nginx'])`, `systemd(ctx).restart('nginx')` |
| `primitive(ctx, …)` | core primitives that act | `ensure(ctx, { … })`, `defer(ctx, action)`, `invoke(ctx, command, args)` |
| `primitive(ctx).method(…)` | core primitives with several members | `log(ctx).info('…')`, `ask(ctx).confirm({ … })`, `reboot(ctx).ifRequired()` |
| `` tag(ctx, options?)`…` `` or `tag(ctx, options?)([…])` | plain commands | `` remote(ctx)`systemctl reload nginx` ``, `remote(ctx)(['docker', 'run', '--name', name, image])`, `` local(ctx)`git rev-parse HEAD` ``, `local(ctx)(['git', '-C', directory, 'pull'])` |

```ts
import { defer, defineDeferredAction, defineTask, invoke, log, remote } from 'taskop-core';
import { apt, file, systemd } from 'taskop-operations';
import { timedatectlShow } from 'taskop-shell';

const restartNginx = defineDeferredAction({
	name: 'restart-nginx',
	run: async (ctx) => {
		await systemd(ctx).restart('nginx');
	},
});

export const siteTask = defineTask({
	name: 'site',
	run: async (ctx) => {
		// operations
		await apt(ctx).packages(['nginx']);

		const site = await file(ctx).content({
			path: '/etc/nginx/sites-enabled/app.conf',
			content: `server { server_name ${ctx.host.name}.example.com; root /srv/app; }\n`,
		});

		// primitives
		if (site.changed) {
			defer(ctx, restartNginx);
		}

		const time = await invoke(ctx, timedatectlShow);

		log(ctx).info(`time zone: ${time?.timezone ?? 'unknown'}`);

		// a plain command: the value is one argument
		const release = 'v1.2.3';

		await remote(ctx)`git -C /srv/app checkout ${release}`;
	},
});
```

**Commands are safe to put values into.** In `` remote(ctx)`…` `` and `` local(ctx)`…` `` every interpolated value stays one
shell argument, and an array becomes several; only `raw(…)` and a nested `RawShell` go in as they are. Values reach
the host as variables, never parsed as code; the log shows them quoted ([shell-safety.md](shell-safety.md#what-runs)).
A path with spaces or a value with `;` can't break the command. A secret can't be interpolated at all: pass it through
`env` or `input` (see [execution-and-transports.md](execution-and-transports.md#commands) and
[secrets.md](secrets.md#masking)).

With many values and no shell syntax, write the command as an array of its words instead, like the array form of `CMD`
in a Dockerfile; every string is one word, and pipes, `$HOME` or `*` in it are plain text:

```ts
await remote(ctx)(['docker', 'run', '-d', '--name', name, image]);
await local(ctx)(['git', '-C', directory, 'pull']);
```

Which form when, recipes and what stays dangerous: [shell-safety.md](shell-safety.md).

## What calls return

- **A step result.** Whatever touches a host — `ensure`, the changing methods of operations, `remote` — is a step and
  returns a `StepResult`: `status` (`ok`, `changed`, `would-change`, `skipped`, `failed`), `changed` (`true` only for
  `changed`) and the `diff` when one was asked for. React to it with `if (result.changed)`; in check mode it is
  `would-change` with `changed: false`, so nothing downstream reacts to a change that didn't happen. A failed step
  throws and fails the task, unless the call has `ignoreErrors: true`. Statuses are described in
  [context-and-primitives.md](context-and-primitives.md#steps), and
  [`examples/files-and-ensure`](../examples/files-and-ensure/README.md) uses `result.changed` and `defer` in a working
  config.
- **`remote` and `local`** add the command's output to it: `executed`, `exitCode`, `stdout`, `stderr` (`executed: false`
  when check mode or a `creates`/`removes`/`unless` guard skipped it).
- **`invoke`** gives a read-only command's parsed answer as it is (`string | null` for `readFile`), and a changing
  command's step result with `executed` and, when it ran, `result`.
- **Reading methods** of operations return data: `docker(ctx).ps()`, `probe(ctx).ports()`, `systemd(ctx).status(…)`.
- `defer` and the members of `log` return nothing.

**Operations are memoized per context.** `file(ctx)` returns the same object every time within a task, and so does
`log(ctx)`. It is the API object that is memoized, not the calls: every `file(ctx).content(…)` reads the host again.
To remember something for the run or for a host, use `runMemo(ctx)` / `hostMemo(ctx)`
([context-and-primitives.md](context-and-primitives.md#caches)).

## Your own operations and commands look the same

An operation of yours is `defineOperation((ctx) => ({ … }))` and is called as `name(ctx).method(…)`; a command of yours
is `defineCommand({ name, readOnly, build, parse })` from `taskop-shell` and is run with `invoke(ctx, command, args)`.
They get the same steps, check mode, masking and memoization as the built-in ones, because they are built from the same
primitives ([overview.md](overview.md#your-own-commands-and-operations)). The base of an idempotent step is `ensure`
([context-and-primitives.md](context-and-primitives.md#idempotency-and-ensure)). A command and an operation of your own
over `ensure`, with their tests and the output of check mode and diffs, are in
[`examples/files-and-ensure`](../examples/files-and-ensure/README.md), and [how-to.md](how-to.md) builds them step by
step.
