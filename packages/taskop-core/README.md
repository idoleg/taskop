# taskop-core

The engine of taskop: the `define*` functions a config is written with, the primitives task code calls, the plan, the
runner, the transports (ssh and local), the events, and the `createTaskop` facade that frontends drive runs through. It
has no CLI, no UI and no prompt library: it reports everything as events and asks through an `Interaction` port.

Its place among the packages ([overview.md](../../docs/overview.md#packages)):

- [`taskop-shell`](../taskop-shell/README.md), below it, builds commands and parses their output;
- [`taskop-operations`](../taskop-operations/README.md), above it, holds the built-in operations (`file`, `apt`,
  `systemd`, `docker`, …) and secret sources, built only on this package's public API;
- [`taskop`](../taskop/README.md) is the `taskop` binary, one frontend over the facade.

How the whole thing works internally is described in [the architecture docs](../../docs/README.md); this README is the
map of the package. taskop is pre-1.0: the API may change between minor versions.

## A minimal config

```ts
import { allHosts, defineConfig, defineHost, defineModule, defineTask, remote } from 'taskop-core';
import { apt, file } from 'taskop-operations';

// your server: address and SSH user
const web1 = defineHost({ name: 'web1', connection: { host: '203.0.113.10', user: 'deploy', become: true } });

const packagesTask = defineTask({
	name: 'packages',
	run: async (ctx) => {
		await apt(ctx).packages(['curl', 'nginx']);
	},
});

const siteTask = defineTask({
	name: 'site',
	dependsOn: [packagesTask],
	run: async (ctx) => {
		const result = await file(ctx).content({ path: '/etc/nginx/conf.d/app.conf', content: 'server { listen 80; }\n' });

		if (result.changed) {
			await remote(ctx)`systemctl reload nginx`;
		}
	},
});

export default defineConfig({
	hosts: [web1],
	modules: [defineModule({ name: 'web', hosts: allHosts, tasks: [packagesTask, siteTask] })],
});
```

Saved as `taskop.config.ts`, it runs with `taskop run web --check --diff` ([CLI README](../taskop/README.md)). Every
field of the config is described in [config.md](../../docs/config.md).

## `define*` — what runs where

The config half: pure functions that return typed descriptors. Nothing runs on import; the config is validated on load
and turned into a plan before anything connects.

| Function | What it declares |
|---|---|
| `defineConfig` | The default export of `taskop.config.ts`: hosts, groups, modules, root tasks, flows, preflight checks, vars, defaults. |
| `defineHost` | A host: its ssh connection (`host`, `port`, `user`, `jumpHost`, `become`), an optional bootstrap connection, host vars. |
| `defineGroup` | A named set of hosts and groups. Built in: `allHosts` (`all`) and `localHost` (`local`, the machine running `taskop`). |
| `defineModule` | Tasks of one topic with their default hosts and module preflight checks. |
| `defineTask` | A unit of work: `run(ctx, vars)` with its name, hosts (or `chooseFrom(…)` to pick them at run time), tags, `dependsOn`, `dangerous`, declared vars. |
| `defineFlow` | A recurring job: tasks and whole modules from several modules in its own order, on its own hosts. |
| `defineCheck` | A preflight check: `run` once per run and/or `host` on each host, read-only, before the first task. |
| `defineDeferredAction` | An action that runs once per host after its tasks, with every payload `defer` collected ("reload nginx once"). |
| `defineOperation` | A reusable API over primitives, memoized per context — how the built-in operations are made, and how you make your own. |
| `cliVar`, `SecretValueSchema` | Schemas for declared vars: one with its own parser for `--var` text, one that only takes a masked secret. |

Commands are declared with `defineCommand` of [`taskop-shell`](../taskop-shell/README.md), not here. There is no
`definePrimitive` in the public API: the primitives below are a fixed set, and new behavior is built as an operation
over them ([your own commands and operations](../../docs/overview.md#your-own-commands-and-operations)).

## Core primitives — what task code does

A primitive is a function that takes a context: the only way code reaches a host, the run's events and the user. Tasks,
preflight checks, deferred actions and operations call them; their types say which contexts they take (one that
changes a host needs a task or a deferred action, not a preflight check). Details, contexts and options are in
[context-and-primitives.md](../../docs/context-and-primitives.md#primitives).

| Primitive | What it does |
|---|---|
| `` remote(ctx, options?)`…` ``, `remote(ctx, options?)([…])` | Runs a command on the host: a template, where each value in `${}` stays one argument, or an array of words like `['docker', 'run', '--name', name, image]`. |
| `` local(ctx, options?)`…` ``, `local(ctx, options?)([…])` | The same on the machine running `taskop`. |
| `invoke(ctx, command, args, options?)` | Runs a `defineCommand` command: builds it, checks its programs, runs it, parses the output. |
| `ensure(ctx, { name, check, apply, diff? })` | An idempotent step: `ok` when `check` holds, `would-change` in check mode, else `apply`. |
| `facts(ctx)` | Facts about the host: OS, architecture, memory, network, docker, … gathered once per run. |
| `programs(ctx)` | Whether programs are on the host: `has(name)`, `require(names, { by })`. |
| `log(ctx)` | Messages, tables, dumps and values for the user. |
| `ask(ctx)` | Questions through the `Interaction`: `confirm`, `select`, `multiselect`, `text`, `password` (hidden input, a masked `SecretValue`); `isInteractive` tells whether anyone can answer. |
| `defer(ctx, action, payload?)` | Requests a deferred action from a task. |
| `reboot(ctx)`, `rebootStatus(ctx)` | Mark a reboot as required (`require(reason)`), reboot now or only if required and wait for the host to return; check whether a reboot is required and why. |
| `connection(ctx)` | The current connection; switches from the bootstrap connection to the regular one. |
| `download(ctx, …)`, `rsync(ctx, …)` | File transfer: a command's stdout into a local file; a directory through rsync. |
| `maskSecret(ctx, value)` | Registers a value as a secret: a `SecretValue`, masked in every event. |
| `localPath(ctx, value)` | A path relative to the config directory. |
| `runMemo(ctx)`, `hostMemo(ctx)` | Caches for the run and for one host in the run. |

`file`, `apt`, `systemd` and the rest are operations of [`taskop-operations`](../taskop-operations/README.md),
built on these primitives; they are not part of the core.

## Driving runs from code

`createTaskop` opens a session over a config and gives `plan`, `run`, `exec`, the queries (`hosts`, `groups`,
`modules`, `tasks`, `flows`, `vars`, `facts`, `connections`), `disconnect`, `reload`, `close` and `subscribe` for the
events of the whole session ([`Taskop`](./src/facade/taskop.types.ts)); a run is a `RunHandle` to subscribe to. Frontends import it from
`taskop-core/client`, an entry point whose static imports never reach the runner, the transports or the config
loaders. An example and the session API are in [overview.md](../../docs/overview.md#the-cli-and-the-core); events,
`RunState` and reporters in [events-and-reporting.md](../../docs/events-and-reporting.md).

The engine is public too, for tools of your own: `loadConfig`, `validateConfig`, `createPlan`, `startRun`.

## Errors and codes

Errors the core throws are `TaskopError`s (from `taskop-shell/errors`): `message` is a code such as
`core.command.failed` (`CommandFailedError`), `details` hold the data. The classes user code may catch are exported:
`CommandFailedError`, `MissingProgramsError`, `ContextExpiredError`, `PreflightMutationError`,
`InteractionRequiredError`, `ConfigLoadError`, `ConfigValidationError`, `PlanError`, `RebootTimeoutError`, … The code
maps (`CoreErrorDetails`, `CoreTextParams`) are exported as types; the English words live in the CLI's catalogs.
The contract is in [events-and-reporting.md](../../docs/events-and-reporting.md#the-text-contract).

## Entry points

| Entry point | For |
|---|---|
| `taskop-core` | Configs, tasks and your own operations: `define*`, primitives, error classes, types; also the facade and the engine, and `createTransportCommand` for your own `Transport`. |
| `taskop-core/client` | Frontends: `createTaskop`, `nonInteractive`, `createRunState`/`reduceRunState`, events and their types, errors. |
| `taskop-core/testing` | Tests: `createFakeTransport`, `createTestContext`, `runTestTask`, `runTestCheck`, `snapshotSteps`, `scriptedInteraction`, `createFakeClock`, `answerFacts`, … — [testing.md](../../docs/testing.md). |

ESM only, Node `>=22.18.0`. One copy of the core per process: a second one fails with `DuplicateCoreError`
([config.md](../../docs/config.md#loading)).

## Inside the package

`src/` follows a layer order (`shared` < `services` < `context` < `execution` < `config` < `primitives` < `plan` <
`run-model` < `runner` < `facade` < entry points): a folder imports only the ones below it, another layer only through
its `index.ts`. The layers, what lives in each and the exceptions are described in
[overview.md](../../docs/overview.md#core-layers).

- New code goes to the lowest layer that has everything it needs; ESLint and `src/layer-boundaries.test.ts` check the
  layer order, `src/public-api-imports.test.ts` keeps `/client` free of the runner.
- The core never writes to stdout or calls `process.exit`: everything is an event. Only the transport uses `zx`.
- No user-facing text ([user-facing text as codes](../../AGENTS.md#user-facing-text-as-codes)): a new error or
  message is a code in [`src/shared/core-codes.types.ts`](./src/shared/core-codes.types.ts) and a message in
  `CoreMessages` of the CLI.
- The rest — code style, tests, keeping [`docs/`](../../docs/README.md) true — is common to all packages:
  [AGENTS.md](../../AGENTS.md).
