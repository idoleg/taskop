# Config

The config is the default export of `taskop.config.ts`: `defineConfig({ … })` with everything a session works with —
hosts, groups, task modules, flows, preflight checks, vars and defaults. Every `define*` is a pure function that
returns a typed descriptor; nothing runs on import. Types: [`config/define/define.types.ts`](../packages/taskop-core/src/config/define/define.types.ts).

```ts
import { defineConfig, defineGroup, defineHost } from 'taskop-core';

// your servers: address, port and SSH user; web2 is reached through web1
const web1 = defineHost({ name: 'web1', connection: { host: 'web1.example.com', port: 2222, user: 'deploy', become: true } });
const web2 = defineHost({ name: 'web2', connection: { host: '10.0.0.2', user: 'deploy', jumpHost: web1, become: true } });
const web = defineGroup({ name: 'web', hosts: [web1, web2] });

export default defineConfig({
	hosts: [web1, web2],
	groups: [web],
	modules: [baseModule, appModule],
	flows: [setupFlow],
	preflight: [secrets],
	vars: { appDirectory: '/srv/app' },
	defaults: { keepConnections: '10m' },
});
```

| Field | What it is |
|---|---|
| `hosts`, `groups` | Every host and group a selection can name (`selection.hosts`). Registered explicitly: selections work with names, including hosts no task refers to. |
| `modules` | Task modules. |
| `tasks` | Root tasks, without a module. |
| `flows` | Ordered jobs over tasks from several modules. |
| `preflight` | Checks before the first task of every run. |
| `vars` | Config vars. |
| `defaults` | `logDirectory` (`.taskop/logs`) — where a frontend writes run logs; `slowThresholdMs` (`10000`) — durations above it are highlighted by a frontend; `keepConnections` (unset by default) — how long ssh connections are kept open after a run ([kept connections](execution-and-transports.md#controlmaster)). The core only validates and hands over the first two (`taskop.defaults`); how the CLI uses them is described in [cli.md](cli.md#output). |

Run paths resolve against the config directory, not the current one: the log directory, the ssh control sockets
(`.taskop/cm`) and `localPath(ctx, value)`.

## Hosts and groups

`defineHost({ name, description?, connection, bootstrapConnection?, vars? })`:

- `connection.host`, `port` and `user` are `Resolvable`: a value, or a function that takes a `RunContext`, called
  lazily, only for hosts in the run, before connecting (e.g. an address read from a local secret). `port` defaults to
  22.
- `jumpHost` is another host; taskop reaches the target through it with a nested `ProxyCommand`
  ([execution-and-transports.md](execution-and-transports.md#ssh-options)).
- `become: true` runs every command through `sudo -n`. `connectTimeout` (a `Duration`, `10s` by default; `0` means no
  limit of its own) bounds the ssh connection attempt.
- `bootstrapConnection` is laid over `connection` in a `mode.bootstrap` run: the first connection to a fresh server
  (another port, no `become`) ([runner.md](runner.md#modes)).

`defineGroup({ name, hosts })` takes hosts and other groups. Two groups are built in:

- **`allHosts`** (name `all`) — every host in `defineConfig({ hosts })`. It is never declared or registered, and
  `all` in `selection.hosts` always works.
- **`localHost`** (name `local`) — the machine running `taskop`, for tasks that don't need a server (generating
  keys, local preparation). It is never listed in `hosts` or in groups and is not part of `allHosts`: the config
  registers it itself when a task, module, flow or check names it, and a task runs there only when `localHost` is in
  its own hosts or its module's. Commands go to local processes, without ssh, `bootstrap` or `become`;
  `ctx.host.connection` shows `localhost:22`.

Names of hosts, groups, modules, tasks and flows match `^[A-Za-z0-9][A-Za-z0-9._-]*$` (`:`, `,`, `*`, `!`, `@` and `#`
mean something in selectors); `all` and `local` are reserved. An empty host list is an error wherever it would mean
"nowhere": a task, a module, a flow, a check, a group (except `allHosts`).

## Modules and tasks

```ts
import { allHosts, chooseFrom, defineModule, defineTask } from 'taskop-core';
import { file, systemd } from 'taskop-operations';

export const sshdTask = defineTask({
	name: 'sshd',
	description: 'sshd: keys only',
	tags: ['security'],
	dependsOn: [packagesTask],
	dangerous: 'may drop the current ssh connection',
	run: async (ctx) => {
		const result = await file(ctx).content({ path: '/etc/ssh/sshd_config', content: renderSshdConfig(), mode: '0600' });

		if (result.changed) {
			await systemd(ctx).restart('ssh');
		}
	},
});

export const restartTask = defineTask({ name: 'restart', hosts: chooseFrom(allHosts), run: async (ctx) => { … } });

export const baseModule = defineModule({ name: 'base', hosts: allHosts, tasks: [packagesTask, sshdTask] });
```

- A **task** (`defineTask`): `name`, `description?`, `hosts?`, `tags?`, `dependsOn?`, `dangerous?` (a reason to confirm
  before it runs, see [runner.md](runner.md#modes)), `vars?` (declared vars, below) and `run(ctx, vars)`. Its id is
  `module:name`.
- A **module** (`defineModule`): `name`, `description?`, `hosts?` (the default for its tasks), `tasks` (their order is
  the order a module selector expands to) and `preflight?`: checks that join the plan only when one of the module's
  tasks is in it, and run only on those tasks' hosts. A config-level check runs for every plan, so a check for what
  another module installs (a container runtime, a CLI tool) would fail the setup of a fresh host before that module
  had a chance to install it.
- **Task hosts** are the task's own, else its module's:
  - a host selector: the task runs on all of those hosts unless `selection.hosts` narrows them;
  - `chooseFrom(selector)`: the hosts are chosen from these at run time — `selection.hosts`, or the frontend asks
    (`Plan.hostChoice`);
  - none at all: the task needs `selection.hosts` on every run.
- **Root tasks** (`defineConfig({ tasks })`) are put into an implicit module with an empty name, so their id and
  selector are `:name` (`:reboot`); they have no module hosts.
- A task object belongs to one module only; a task in `dependsOn` must be in the config; dependency cycles are errors.

## Flows

A flow is a recurring job: tasks from several modules in its own order, on its own hosts.

```ts
import { defineFlow } from 'taskop-core';

export const setupFlow = defineFlow({
	name: 'setup',
	description: 'Set up a new server',
	hosts: web,
	tasks: [healthTask, baseModule, dockerModule, rebootTask, healthTask],
});
```

- `tasks` takes tasks and whole modules (expanded in module order). Tasks keep their ids, and a task may repeat: each
  repeat is a task run with its own id ([runner.md](runner.md#the-plan)).
- Every `dependsOn` must come earlier in the flow (checked on load). A task with hosts of its own runs only on those
  of them that are in the flow, and a task allowed on none of the flow's hosts is a config error.
- The selector is `@setup` (`@setup!` confirms every dangerous task), and a flow must be the only selector. Hosts run
  the flow one after another, in config order.

[`examples/multi-host-flow`](../examples/multi-host-flow/README.md) is a runnable example: a flow over two groups,
vars per host, and a rolling deploy one host at a time.

## Preflight checks

A check runs after connecting and before the first task, and may only read: a command without `readOnly` there is a
`PreflightMutationError`. Any `PreflightCheck` object fits — a secret source is one ([secrets.md](secrets.md)) — or one
made by `defineCheck`:

```ts
import { allHosts, defineCheck, remote } from 'taskop-core';
import { Type } from 'typebox';

export const diskSpaceCheck = defineCheck({
	name: 'disk-space',
	hosts: allHosts,
	vars: { appDirectory: Type.String() },
	host: async (ctx, { appDirectory }) => {
		await remote(ctx, { readOnly: true })`test -d ${appDirectory}`;
	},
});
```

`run(ctx: RunContext)` runs once per run, `host(ctx: PreflightContext, vars)` on each plan host (narrowed by the
check's `hosts`); a check needs at least one of them. Config-level checks don't run on `local` unless their `hosts`
name `localHost`. Names are unique; the same check may sit in several modules, but not in the config and a module at
once. All failed checks are reported together, and no task runs. The checks of
[`examples/multi-host-flow`](../examples/multi-host-flow/README.md#a-preflight-check-that-fails) read the system of
every host from its facts and its free disk space against a host var.

## Vars

Values come from the config, the hosts and the caller (`mode.vars`, `--var` in the CLI); types come from the tasks.

```ts
import { cliVar, defineTask, SecretValueSchema } from 'taskop-core';
import { Type } from 'typebox';

export const backupTask = defineTask({
	name: 'backup',
	vars: {
		appDirectory: Type.String(),
		tables: cliVar(Type.Array(Type.String(), { default: [] }), (text) => text.split(',')),
		password: SecretValueSchema,
	},
	run: async (ctx, { appDirectory, tables, password }) => { … },
});
```

- **Levels**, from weakest to strongest: the schema's `default` < config vars < host vars < `mode.vars`. A task gets only
  its declared vars as the second argument of `run`, typed by the schemas; a `Type.Optional` var without a value is
  absent. Two tasks may declare the same key with different schemas.
- **Functions.** A config or host var may be a function. Config var functions get `VarsContext` (a `RunContext`
  without `vars`); host var functions get `HostVarsContext` (config vars, and `ctx.host` with its resolved regular
  connection). The runner calls them before connecting: config var functions once per run, host var functions once
  per plan host. Task contexts see plain values.
- **`mode.vars`** (`{ key: 'text' }`) must be declared by a task or check in the plan, otherwise it is a plan error
  (`core.vars.unknown-cli`). The text is converted by the schema (`Value.Convert` for numbers and booleans) or by the
  `cliVar` parser, which wraps the outermost schema.
- **Secrets** are declared with `SecretValueSchema`: the value must come through `maskSecret`, and a plain string fails.
- **Checks.** `createPlan` checks plain values against the schemas for every host × task pair. Function results are
  checked while connecting, and a mismatch fails the host with `VarsValidationError`. `validateConfigVars(config)`
  does the same without `mode.vars` for every task and check on all their hosts, for a config test.
- **`ctx.vars`** holds every var from every level, untyped (`VarsRecord`); in a task, reading a var it doesn't declare
  works but emits a `debug` log once per key. Paths in vars become absolute local paths with `localPath(ctx, value)`.
- The plan lists every declared var with its level and owner (`Plan.vars`); `taskop.vars` returns the resolved values.

Code: [`config/vars/`](../packages/taskop-core/src/config/vars), [`plan/plan-vars.ts`](../packages/taskop-core/src/plan/plan-vars.ts),
[`runner/vars/`](../packages/taskop-core/src/runner/vars).

## Loading

`loadConfig(source)` ([`config/load/load-config.ts`](../packages/taskop-core/src/config/load/load-config.ts)) takes a
`ConfigSource`:

- `{ loader: 'node' | 'tsx', directory, fileName? }` — a file, `taskop.config.ts` by default;
- `{ loader: 'memory', config, directory? }` — a config object (tests, programmatic use).

The steps: resolve the path → import → check the default export has `hosts` and `modules` → `validateConfig`. Load
errors are `ConfigLoadError` (`core.config.not-found`, `core.config.load-failed` with the original error as `cause`,
`core.config.no-default-export`, `core.config.import-by-path`).

- **Loaders.** `node` (the default) lets Node strip the types: imports must name the `.ts` file and the syntax must be
  erasable. It is the default because it starts several times faster than registering tsx. `tsx` registers the tsx
  global hook on first use, for code Node can't load (`.js` imports of `.ts` files, non-erasable syntax); a failed
  `node` load suggests `tsx` (`suggestTsx` in the error details). The tsx hook stays on for the whole process, so tasks
  may import `.ts` modules later.
- **One load per process.** The config is imported by its real path and Node caches the module (or the error), so a
  second load gets the same result; `reload()` on the `none` facade throws `TaskopUnsupportedError`.
- **User code and packages.** A resolve hook ([`loaders/user-code-hook.ts`](../packages/taskop-core/src/config/load/loaders/user-code-hook.ts))
  treats as user code every file whose nearest `package.json` is the config's, and collects them (`LoadedConfig.files`).
  Importing another package's file by path from user code is an error: it would create a second instance of that
  module, whose classes the core doesn't recognize, so import packages by name. A second copy of the core in the
  process fails with `DuplicateCoreError`.

How the CLI finds the file and picks the loader is described in [cli.md](cli.md#config-file).

## Validation

`validateConfig(config)` ([`config/validate/`](../packages/taskop-core/src/config/validate)) normalizes the config (the root
module, the host registry with `localHost` when used, task entries, defaults, preflight entries), collects every issue
and throws one `ConfigValidationError` whose `issues` are coded texts. The checks cover names,
references to hosts and groups, empty host lists, modules and dependencies, flows, preflight checks and defaults; each
category is one file in [`config/validate/rules/`](../packages/taskop-core/src/config/validate/rules).

The result, `ValidatedConfig` ([`config/config.types.ts`](../packages/taskop-core/src/config/config.types.ts)), resolves
groups to host names, expands flows and attaches ids to tasks; the plan and the runner work only with it.
