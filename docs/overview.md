# Overview

taskop runs **tasks** on hosts over SSH: server setup, deployments, maintenance. It is TypeScript-first:

- the config, the tasks and file templates are TypeScript; Node loads `taskop.config.ts` itself (type stripping), with
  no build step;
- nothing is installed on the hosts: commands go through the system `ssh` (so `~/.ssh/config`, ssh-agent, `known_hosts`
  and jump hosts work as usual) and run in `bash` there;
- the units of work are **tasks**, grouped into **modules** by topic and ordered into **flows** for recurring jobs;
- idempotency is cheap where it matters (`ensure`, the built-in operations) but not required of every task.

```ts
import { defineConfig, defineHost, defineModule, defineTask } from 'taskop-core';
import { apt } from 'taskop-operations';

// your server: address and SSH user
const web1 = defineHost({ name: 'web1', connection: { host: 'web1.example.com', user: 'root' } });

const packagesTask = defineTask({
	name: 'packages',
	run: async (ctx) => {
		await apt(ctx).packages(['curl', 'nginx']);
	},
});

export default defineConfig({
	hosts: [web1],
	modules: [defineModule({ name: 'base', hosts: web1, tasks: [packagesTask] })],
});
```

```
taskop run base --check --diff
taskop run base:packages --hosts web1
```

What taskop deliberately is not:

- **not a desired-state engine** like Terraform or Pulumi: there is no state file and no graph of resources; a task
  reads the host and changes what differs, and idempotency is per operation;
- **no template language of its own**: a file template is a TypeScript function of the vars;
- **not a CI system**: a run starts from a developer's machine, with its ssh config, agent and terminal;
- **not for provisioning machines**: hosts already exist and are reachable over SSH;
- **macOS and Linux only** on the client; the hosts are Linux with `bash`.

## Concepts

Two halves: the **config** says what runs where and in which order; the **code inside a task** says what happens on the
host.

```mermaid
flowchart TB
    subgraph config["config: what runs where (taskop-core define*)"]
        flow["flow: a recurring job"] -- "tasks and whole modules, in its own order" --> task
        module["module: tasks of one topic"] -- contains --> task["task: a unit of work, run(ctx)"]
        module -. "default hosts" .-> hosts["hosts and groups"]
        flow -. "its hosts" .-> hosts
    end
    subgraph code["code in run(ctx): what happens on the host"]
        operation["operation: a reusable API (file, apt, your own)"]
        command["command: how to call one program and read its answer"]
        primitive["core primitive: remote, invoke, ensure, log, ask, …"]
        operation --> command
        operation --> primitive
        command -- "run by invoke" --> primitive
    end
    task --> operation
    task --> command
    task --> primitive
    primitive --> transport["transport: ssh / local"]
```

| Concept | What it is | Defined with | Package | Selected in the CLI / called in code as |
|---|---|---|---|---|
| **Host**, **group** | Where tasks run; a group is a named set of hosts. | `defineHost`, `defineGroup` | core | `--hosts web1,web` |
| **Task** | One unit of work: a `run(ctx)` function with its name, hosts, tags, dependencies. The smallest thing you select and the thing reported as `ok` / `changed` / `failed`. | `defineTask` | core | `taskop run base:sshd` |
| **Module** | Tasks of one topic with default hosts; selecting a module selects its tasks in order. | `defineModule` | core | `taskop run base` |
| **Flow** | A recurring job: tasks and whole modules from several modules in its own order, on its own hosts. | `defineFlow` | core | `taskop run @setup` |
| **Operation** | A reusable, usually idempotent API of a context, memoized per context; may hold many steps. | `defineOperation` | built-in: operations; yours: your project | `await file(ctx).content({ … })` |
| **Command** | A description of one program call: how to build it and parse its output, whether it is read-only, which programs it needs. Runs nothing by itself. | `defineCommand` | built-in: shell; yours: your project | `await invoke(ctx, systemctlShow, ['nginx.service'])` |
| **Primitive** | A function of the core bound to a context: the only way code reaches the host, the run's events and the user. Fixed set, not extendable. | (internal) | core | `` await remote(ctx)`…` ``, `ensure(ctx, …)` |

The config half is data: it is validated on load and turned into a plan before anything connects. The code half runs
only inside a task (and in preflight checks and deferred actions, which get the same kind of context). Each action
a primitive performs — a command, an `ensure` — is reported as a **step**. An operation is not reported itself, only
the steps it makes (named by it, e.g. `file /etc/app/app.conf`); a command run by `invoke` is one step, named after the
command. See [config.md](config.md) for the config half, [api.md](api.md) for how the code half looks to a task
author, and [context-and-primitives.md](context-and-primitives.md) for how it works.

## Packages

| Package | What it is | Entry points |
|---|---|---|
| [`taskop-shell`](../packages/taskop-shell) | Builds shell commands and parses their output; runs nothing. `rawShell`/`raw`/`toScript`, quoting, parsing helpers, `defineCommand` and the command catalog, the error contract. Its only dependency is `typebox`. | `.`, `/testing`, `/errors`, `/quote` |
| [`taskop-core`](../packages/taskop-core) | Config `define*` functions, the runner, primitives (`remote`, `ensure`, `log`, …), `defineOperation`, transports, events, the `createTaskop` facade. No CLI, UI or prompt libraries. | `.`, `/client`, `/testing` |
| [`taskop-operations`](../packages/taskop-operations) | Built-in operations (`file`, `apt`, `systemd`, `docker`, `ufw`, `wait`, …) and secret sources (`createEnvSecrets`, `createOnePassword`), written only on the core's public API. | `.` |
| [`taskop`](../packages/taskop) | The `taskop` binary: commands, reporters (console, log file), query views, message catalogs. | bin `taskop`, `/reporters`, `/messages` |

Dependencies go one way:

```mermaid
flowchart RL
    core["taskop-core"] --> shell["taskop-shell"]
    operations["taskop-operations"] -- peer --> core
    operations -- peer --> shell
    cli["taskop (CLI)"] -- /client --> core
    cli -- "/quote, /errors" --> shell
    config["user code: taskop.config.ts"] --> core
    config --> operations
    config --> shell
```

- The core depends on the shell layer; the operations take both as **peer** dependencies, so there is one copy of each
  per process (`RawShell` is recognized by `instanceof`; a second core copy is an error, see
  [config.md](config.md#loading)).
- The CLI takes the core only through `taskop-core/client` and the shell layer only through `/quote` and
  `/errors`; from `taskop-operations` it takes types only (the code maps for its catalog).
- User code (the config, tasks, your own operations) imports the core, the operations and the shell layer; it depends on
  the CLI only for the binary.
- ESM only, Node `>=22.18.0` (type stripping and `module.registerHooks`).

The boundaries are checked by ESLint and by `layer-boundaries.test.ts` in each package: e.g. the core never writes to
stdout or calls `process.exit` (everything is an event), only its transport uses `zx`, and the operations never reach
core internals. Each package's layout and code rules are in its README:
[core README](../packages/taskop-core/README.md), [shell README](../packages/taskop-shell/README.md) (writing commands),
[operations README](../packages/taskop-operations/README.md) (writing operations),
[CLI README](../packages/taskop/README.md) (using and extending the CLI). The core layers are below.

## Your own commands and operations

The shell layer and the operations are there to help, not to limit you. Everything they are built from is public, so
user code works at whatever level fits a task, and mixes levels freely:

| Level | What you write | Built on |
|---|---|---|
| Plain commands in a task | `` remote(ctx)`…` `` or `remote(ctx)([…])`, `` local(ctx)`…` `` or `local(ctx)([…])`, `ensure`, `log`, `ask` | core primitives only |
| Your own command | `defineCommand` from `taskop-shell`: how to call a program and parse its answer; run with `invoke` | the shell layer + `invoke` |
| Your own operation | `defineOperation` from `taskop-core`: a reusable API | primitives, your own or built-in commands, built-in operations |
| Built-in operations | `file`, `apt`, `systemd`, `docker`, … | everything above |

Your own commands and operations live in your project (next to the config, or in a package of your own); nothing has
to be added to `taskop-shell` or `taskop-operations`, and the package rules (folder layout, error codes, message
catalog, generated reference) don't apply. A plain `Error` thrown from your code is shown with its message.

```ts
import { defineOperation, defineTask, ensure, invoke, remote } from 'taskop-core';
import { file } from 'taskop-operations';
import { defineCommand, rawShell } from 'taskop-shell';

const timezoneShow = defineCommand({
	name: 'timedatectl show',
	readOnly: true,
	build: () => rawShell`timedatectl show --property=Timezone --value`,
	parse: ({ stdout }) => stdout.trim(),
});

const timezoneSet = defineCommand({
	name: 'timedatectl set-timezone',
	readOnly: false,
	build: (zone: string) => rawShell`timedatectl set-timezone -- ${zone}`,
});

export const timezone = defineOperation((ctx) => ({
	set: async (zone: string) =>
		ensure(ctx, {
			name: `timezone ${zone}`,
			check: async () => (await invoke(ctx, timezoneShow, undefined)) === zone,
			apply: async () => {
				await invoke(ctx, timezoneSet, zone);
			},
		}),
}));

export const webTask = defineTask({
	name: 'web',
	run: async (ctx) => {
		await timezone(ctx).set('UTC'); // your own operation over your own commands
		await file(ctx).content({ path: '/etc/app/app.conf', content: 'port=8080\n' }); // built-in operation
		await remote(ctx)`systemctl reload nginx`; // a plain command
	},
});
```

What each level gives you: a command is checked for its programs, runs in check mode when it is `readOnly`, and returns
a typed result; `ensure` gives `ok` / `changed` / `would-change` and a diff; an operation is memoized per context and
reads like the built-in ones. How each works is described in [context-and-primitives.md](context-and-primitives.md),
[execution-and-transports.md](execution-and-transports.md#commands). Contributing a command or an operation to the
packages themselves follows their rules, in the [shell README](../packages/taskop-shell/README.md) and the
[operations README](../packages/taskop-operations/README.md).

## Core layers

The core is "ports and adapters": the CLI, reporters and other frontends are adapters over the facade; the transport,
`Interaction` and the clock are ports with fakes; `config` → `plan` → `runner` is the engine. Its folders are
stacked in layers, the **layer order**, and a folder imports only the ones below it (types included):

```
shared < services < context < execution < config < primitives < plan < run-model < runner < facade < entry points
```

| Layer | What lives there |
|---|---|
| `shared` | Durations, error serialization, `core.*` code maps, small helpers. |
| `services` | Ports: transports (`ssh`, local, processes), events (bus, scope, event vocabulary), `Interaction`, clock, secret masker, memo store. |
| `context` | Context types and the registry that binds services to a context, `defineOperation`, run and host resources, the deferred queue, abandoned work. |
| `execution` | The primitive engine: steps (`runStep`), shell execution, command errors, the secret value model. |
| `config` | `define*`, built-in `allHosts`/`localHost`, loading, validation, selectors, config vars. |
| `primitives` | One folder per primitive: `remote`, `local`, `invoke`, `ensure`, `ask`, `log`, `defer`, `facts`, `reboot`, … and `definePrimitive`. |
| `plan` | `createPlan`: selection, order, hosts, plan vars. |
| `run-model` | Run events, `RunResult`, `RunState` and its reducer. |
| `runner` | `startRun`: session, connecting hosts, phases (preflight, deferred), queries (`vars`, `facts`), fakes for `/testing`. |
| `facade` | `createTaskop` and its `none` implementation, facade errors. |
| entry points | `index.ts`, `client.ts`, `testing.ts`, `core-copy.ts`. |

Rules, checked by `eslint-plugin-boundaries` ([`eslint.config.ts`](../packages/taskop-core/eslint.config.ts),
[`layer-boundaries.test.ts`](../packages/taskop-core/src/layer-boundaries.test.ts)):

- another layer is imported only through its `src/<layer>/index.ts`; inside a layer, a subfolder only through its own
  `index.ts`, while files at the root of an ancestor folder (its contract, like `config.types.ts`) are imported directly;
- the entry points are free of the `index.ts` rule: `client.ts` imports file by file on purpose, so the static graph of
  `/client` never reaches the runner, the transports or the loaders (`public-api-imports.test.ts`);
- the one exception is `facade/taskop-errors.ts`, which takes three error classes past `index.ts` for the same reason;
- fakes (`*.fake.ts`) follow the layer order but not the `index.ts` rule, production code never imports a fake, and
  tests are free of both rules; cycles between files in a folder are caught by `import-x/no-cycle`.

How the parts work together during a run (arrows are calls and data, not imports):

```mermaid
flowchart TB
    facade["facade: createTaskop"] --> loader["config: load + validate"]
    loader -- ValidatedConfig --> plan["plan: createPlan"]
    plan -- Plan --> runner["runner: startRun"]
    runner -- "bindContext(ctx, services)" --> contexts["context: run / preflight / task / deferred contexts"]
    contexts --> task["user code: tasks, checks, deferred actions"]
    task --> operations["operations (defineOperation)"]
    operations --> primitives["primitives: remote, ensure, log, ask, …"]
    task --> primitives
    primitives -- "getHostServices(ctx)" --> execution["execution: runStep, executeScript"]
    execution --> transport["services: host transport (ssh / local)"]
    execution -- "step and command events" --> bus["services: event bus (masks secrets)"]
    runner -- "run, host and task events" --> bus
    bus --> state["run-model: reduceRunState → RunState, RunResult"]
    bus --> handle["RunHandle: subscribe, events"]
    handle --> reporters["CLI reporters"]
    primitives -- "ask" --> interaction["services: Interaction (port)"]
```

A context is a plain object; `bindContext` registers its services (transport, event scope, interaction, masker, memo
stores, deferred queue) in a registry, and primitives look them up from `ctx`, so task code never sees services. When a
task ends, `expireContext` aborts `ctx.signal` and later calls through that context throw `ContextExpiredError`
([context-and-primitives.md](context-and-primitives.md#contexts)).

New code goes to the lowest layer that has everything it needs. The CLI has a layer order of its own
(`messages` < `format` < `reporters`, `views` < `cli`); the operations only forbid importing another operation past its
`index.ts`.

## The CLI and the core

The `taskop` binary is one frontend over the core: it turns arguments into a `Selection` and a `RunMode`, provides the
terminal `Interaction` and the reporters, and maps the result to an exit code — all of it described in
[cli.md](cli.md). The other docs describe the core in its own terms (`mode.check`, `selection.hosts`); cli.md maps them
to the flags.

The same session API (`taskop-core/client`) drives runs from code:

```ts
import { createTaskop, nonInteractive } from 'taskop-core/client';

const taskop = await createTaskop({ isolation: 'none', source: { loader: 'node', directory: '.' } });

try {
	const run = await taskop.run({ selectors: ['base'], hosts: ['web1'] }, { mode: { check: true }, interaction: nonInteractive() });

	run.subscribe((event) => console.log(event.type));

	const result = await run.getResult();
} finally {
	await taskop.close();
}
```

The session API is in [`facade/taskop.types.ts`](../packages/taskop-core/src/facade/taskop.types.ts): the loaded
config's `load`, `paths` and `defaults`; `hosts`, `groups`, `modules`, `tasks`, `flows` (what the config holds); `plan`,
`run`, `exec`; `subscribe` (the events of every run); the queries `vars`, `facts`, `connections`, `disconnect`; `reload`
and `close`.

## Lifecycle of a run

```mermaid
sequenceDiagram
    participant CLI as frontend (the CLI)
    participant Facade as createTaskop
    participant Plan as createPlan
    participant Runner as startRun
    participant Host as host transport
    participant Reporters as reporters

    CLI->>Facade: createTaskop({ source, isolation: 'none' })
    Facade-->>CLI: session (config loaded and validated)
    CLI->>Facade: plan(selection, mode)
    Facade->>Plan: createPlan(config, selection, mode.vars)
    Plan-->>CLI: Plan (task runs, preflight, vars, warnings, errors)
    CLI->>Facade: run(plan, { mode, interaction, signal })
    Facade->>Runner: startRun(plan, options)
    Runner-->>CLI: RunHandle
    CLI->>Reporters: subscribe to the RunHandle
    Runner->>Runner: run vars
    Runner->>Host: connect hosts one by one
    Runner->>Host: preflight checks
    loop each host
        Runner->>Host: task runs in plan order (primitives → commands)
        Runner->>Host: deferred actions
    end
    Runner-->>Reporters: events all along (run.started … run.finished)
    Runner->>Host: close transports
    Runner-->>CLI: run.finished with RunResult
    CLI->>Facade: close()
    CLI->>CLI: exit code, check for hanging resources
```

1. **Config.** `createTaskop({ source, isolation: 'none' })` opens a session: it loads the file and validates it into a
   `ValidatedConfig` ([config.md](config.md)).
2. **Plan.** `taskop.plan(selection, mode)` calls `createPlan`, a pure function: which task runs on which host in which
   order, the preflight checks, the declared vars, warnings and errors ([runner.md](runner.md#the-plan)).
3. **Start.** `taskop.run(plan, { mode, interaction, signal })` returns a `RunHandle`; the frontend subscribes to its
   events ([events-and-reporting.md](events-and-reporting.md)).
4. **Phases.** Inside `startRun`: run vars, connecting hosts one by one, the preflight checks, then each host in turn —
   its task runs in order, then its deferred actions. Primitives run commands through the host transport
   ([execution-and-transports.md](execution-and-transports.md)); everything is reported as events.
5. **End.** Transports are closed and `run.finished` carries the `RunResult`; the frontend closes the session. What the
   CLI does at the end (exit codes, hanging resources) is in [cli.md](cli.md#exit-codes).

Queries use the same session without a run: `taskop.facts` connects to hosts, `taskop.vars` resolves vars (with
selectors it builds their plan internally and returns its errors as `planErrors`), `taskop.connections` and
`taskop.disconnect` list and close kept connections.

Entry points into the code: [`facade/taskop.types.ts`](../packages/taskop-core/src/facade/taskop.types.ts) (the session API),
[`runner/start/start-run.ts`](../packages/taskop-core/src/runner/start/start-run.ts) (the phases).
