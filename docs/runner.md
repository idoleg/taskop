# Runner

A run has two halves: `createPlan` decides what will happen, without touching any host; `startRun` makes it happen and
reports every step as an event. A frontend connects them through the facade (`taskop.plan`, `taskop.run`). This doc
uses the core's names (`selection.hosts`, `mode.check`); their CLI flags are listed in
[cli.md](cli.md#options-and-the-core).

## The plan

`createPlan(config, selection, vars)` ([`plan/create-plan.ts`](../packages/taskop-core/src/plan/create-plan.ts)) is a pure
function: no ssh, no secrets, no task code. Its result is serializable data
([`plan/plan.types.ts`](../packages/taskop-core/src/plan/plan.types.ts)).

A **task run** is one entry of the plan: one task at one position in the order. A task selected twice, or repeated in
a flow, has several task runs, and each repeat gets its own id: `app:health`, `app:health#2`. The rest of these docs say
"task run" in this sense.

- `tasks` — the task runs in order: `id`, `taskId`, module, name, tags, `dangerous`, `confirmed`;
- `hosts` — each host with the ids of its task runs, in config order;
- `preflight` — the plan's checks and their hosts;
- `vars` — `PlannedVar { key, level, owner?, kind, value? }` for every declared var and every level that sets it
  (`kind` is `value`, `function` or `unset`);
- `warnings` and `errors` — coded texts. Var problems (an undeclared var in `mode.vars`, a value that doesn't fit its
  schema) are errors too. A plan with errors is rejected before anything starts (`run.rejected`, `PlanError`).

**Selection** ([`Selection`](../packages/taskop-core/src/plan/plan.types.ts)): `selectors`, and optionally `hosts` (names of
hosts and groups), `tags`, `skipTags`, `startAt` and `withDeps`. Selectors:

| Selector | Meaning |
|---|---|
| `base` | every task of the module, in module order |
| `base:sshd` | one task |
| `base:*` | every task of the module |
| `*:health`, `doc*:restart` | `health` in every module; `restart` in every module whose name starts with `doc` |
| `:reboot` | a root task |
| `@setup` | a flow; it must be the only selector |
| `…!` | also confirms the selector's dangerous tasks (`docker:restart!`, `@setup!`) |

`*` matches any part of one name. A selector that matches nothing is a plan error (`core.plan.unmatched-selector`), as
is an unknown name in `hosts`. A task whose hosts are chosen at run time (`chooseFrom`) needs `selection.hosts`;
without it the plan reports the choice in `hostChoice` for the frontend to ask (`core.plan.choose-hosts`). A task with
no hosts at all (neither its own nor its module's) needs `selection.hosts` too; without it the whole plan is rejected
(`core.plan.unbound-tasks`, listing every such task), even when the other tasks are bound: running part of an
under-described plan is worse than a clear error. A plan left without hosts after the filters is an error as well
(`core.plan.empty`).

**Order.** Selectors run in the order given, and each match is a task run of its own (`base base:health` runs `health`
twice). `dependsOn` is the only thing that moves a task run: a dependency that hasn't run yet is moved right before the
first task run that needs it (a `core.plan.dependency-moved` warning). An unselected dependency is a warning
(`core.plan.missing-dependencies`); `withDeps` adds it to the plan, but not by default: the selection remains the single
source of truth for what runs. A dependency that already ran satisfies every later task run
([`plan/order-tasks.ts`](../packages/taskop-core/src/plan/order-tasks.ts)).

## Phases of a run

`startRun(plan, options)` ([`runner/start/start-run.ts`](../packages/taskop-core/src/runner/start/start-run.ts)) returns a
`RunHandle` at once — `runId`, `subscribe(listener)`, `events` (an async iterable), `getResult()`, `abort()` — and works
in the background:

```mermaid
flowchart TB
    start(["run.created, config.loaded"]) --> planErrors{"plan has errors?"}
    planErrors -- yes --> rejected(["run.rejected, PlanError"])
    planErrors -- no --> vars["run vars (the check named vars)"]
    vars -- failed --> skipAll["skip every task run: preflight-failed"]
    vars -- ok --> connect["connect hosts one by one"]
    connect --> preflight["preflight checks"]
    preflight -- preflightOnly --> finish
    preflight -- "a check failed" --> skipAll
    preflight -- ok --> hosts
    subgraph hosts["each connected host, in turn"]
        tasks["task runs in plan order"] -- "a task failed" --> skipRest["skip the host's remaining task runs: host-failed"]
        tasks --> deferred["deferred actions"]
        skipRest --> deferred
    end
    skipAll --> finish
    hosts --> finish(["close transports, run.finished with RunResult"])
```

A failed host connection marks that host failed and skips its task runs with `host-failed` (even when preflight failed
too), and leaves the others running; with `preflightOnly` nothing is skipped or run after the checks. The skip rules of
deferred actions are [below](#deferred-actions).

1. `run.created`, `config.loaded`; a plan with errors → `run.rejected` and a `PlanError`. Otherwise `run.started` with
   the plan and the mode.
2. **Run vars.** Config var functions are called, as the preflight check named `vars`. If it fails, no connection is
   even attempted, and every task run is skipped with `preflight-failed`.
3. **Connect.** Hosts are connected one by one in plan order: connection functions, host vars, the transport and a
   first `true` command (`host.connecting` → `host.connected` / `host.failed`). A host that fails to connect is reported
   failed, and the others go on.
4. **Preflight.** Each check's `run` once, its `host` on each of its hosts (`preflight.started`/`preflight.finished`).
   A failure anywhere skips all task runs on every connected host (`preflight-failed`; a host that failed to connect
   keeps `host-failed`): nothing has changed yet. With `mode.preflightOnly` the run ends here.
5. **Hosts.** One host after another: its task runs in plan order, then its deferred actions
   ([`runner/hosts/execute-host.ts`](../packages/taskop-core/src/runner/hosts/execute-host.ts)). A failed task stops only its
   own host: its remaining task runs are skipped with `host-failed`, and other hosts continue. Host by host rather than
   task by task across hosts (as Ansible does): a host's log reads as one story, a failure leaves the other hosts
   untouched or finished, and an earlier host can prepare something the next one needs (a gateway before the hosts
   behind it).
6. **End.** Transports are closed (kept connections stay open when `keepConnections` is set), and the masked
   `RunResult` is sent in `run.finished`.

### Deferred actions

After a host's task runs, each action requested by `defer` runs once with all its payloads, in the order of the first
request ([`runner/phases/run-deferred.ts`](../packages/taskop-core/src/runner/phases/run-deferred.ts)). How to define and
request one is described in [context-and-primitives.md](context-and-primitives.md#deferred-actions). An action is
skipped (`deferred.finished` with `status: 'skipped'`, no reason) when:

- a task on the host failed, unless `mode.forceDeferred`;
- an earlier deferred action on the same host failed;
- the run is aborted.

With `mode.check` each action that runs reports `would-change` instead of running.

## Modes

`RunMode` ([`context/context.types.ts`](../packages/taskop-core/src/context/context.types.ts)) comes with `taskop.run`;
`resolveRunMode` turns off every field the caller doesn't set (`config.defaults` don't change the mode). Every context
sees it as `ctx.mode`.

- **`check`** — a dry run: commands without `readOnly` are not run (`would-change`), and `ensure` calls only `check`.
  `download`, `rsync` without `dryRun`, and reboots report `would-change`; `reboot(ctx).ifRequired()` is `ok` when no
  reboot is needed. Read-only commands, `rsync({ dryRun: true })` and facts run for real, so the report is accurate.
- **`diff`** — steps that can show their change ([which ones](context-and-primitives.md#diffs)) attach a unified
  diff to `step.finished`. Works with or without `check`.
- **`step`** — before every task run the `Interaction` is asked: run / skip (`step-skip`) / abort.
- **`failFast`** — the first failed host or task stops the run: the remaining work is skipped as `aborted`.
- **`forceDeferred`** — deferred actions run even after a failed task on the host.
- **`bootstrap`** — connects with `bootstrapConnection` laid over `connection`; tasks switch to the regular connection
  with `connection(ctx).useRegular()` ([execution-and-transports.md](execution-and-transports.md#host-transport-and-bootstrap)).
- **`preflightOnly`** — connects and runs the checks, nothing else. **`skipPreflight`** skips the checks, and a warning
  lists them.
- **`timeoutMs`** — the default timeout for every command (none by default). **`vars`** — var values from the caller,
  the strongest level ([config.md](config.md#vars)).

**Confirmations.** A task with `dangerous: '<reason>'` asks for confirmation through the `Interaction` before it runs,
unless `check` is on (nothing changes) or its selector ends with `!`. Declined → skipped with `declined`. The core's
`nonInteractive({ yes })` confirms everything with `yes` and otherwise fails the task with a hint
([interaction.md](interaction.md#implementations)).

**Exec and queries.** `taskop.exec` runs a plan with one generated task that runs one shell command
([`facade/none/exec-config.ts`](../packages/taskop-core/src/facade/none/exec-config.ts)). `taskop.facts` is a query: it
connects like a run (`bootstrap`, jump hosts, the signal) but skips the preflight checks and returns values instead of
events ([`runner/queries/collect-from-hosts.ts`](../packages/taskop-core/src/runner/queries/collect-from-hosts.ts)).
`taskop.vars` resolves vars as a run would — var functions are called — without connecting; with selectors it builds
their plan internally and returns its errors as `planErrors`
([`runner/queries/inspect-vars.ts`](../packages/taskop-core/src/runner/queries/inspect-vars.ts)).

## Why a task didn't run

**At plan time** the task never becomes a task run on that host:

| Cause | What you see |
|---|---|
| `tags` / `skipTags` | the task is left out of the plan |
| `startAt` | task runs before it are left out |
| the task's hosts don't overlap `selection.hosts` | warning `core.plan.excluded-task` |
| a flow task with its own hosts | it runs only on those of them that are in the flow |
| an unselected `dependsOn` | warning `core.plan.missing-dependencies` (select it or set `withDeps`) |
| no hosts of its own or its module's, no `selection.hosts` | error `core.plan.unbound-tasks`: the whole plan is rejected |
| every task filtered out | error `core.plan.empty` |

**At run time** the task run is reported with `task.skipped` and a reason:

| Reason | Cause |
|---|---|
| `preflight-failed` | the run vars or a preflight check failed |
| `host-failed` | the host failed to connect, or an earlier task on it failed |
| `aborted` | the run's signal (Ctrl+C in the CLI), abort in `step`, or `failFast` after a failure |
| `declined` | a dangerous task was not confirmed |
| `step-skip` | skipped in `step` |
| `filtered` | a defensive fallback: the task run isn't in the config (the plan normally prevents it) |

## Statuses and the summary

- Steps and tasks: `ok`, `changed`, `would-change`, `skipped`, `failed`
  ([context-and-primitives.md](context-and-primitives.md#steps)).
- `RunResult` ([`run-model/run-result.types.ts`](../packages/taskop-core/src/run-model/run-result.types.ts)), per host: its
  worst status, counters by tasks and deferred actions (not by steps), duration, requested and executed deferred
  actions, the first error. For the run: `aborted`, `preflightFailed`, `durationMs` and the slowest steps. How the CLI
  prints it and maps it to an exit code is described in [cli.md](cli.md#exit-codes).

## Cancellation

Aborting the `signal` passed to `taskop.run` (or calling `handle.abort()`) stops the run: running commands are killed
and report `stopReason: 'aborted'`, open questions close, remaining task runs and deferred actions are skipped,
transports are closed, and `run.finished` arrives with `aborted: true`. Task code sees the abort through `ctx.signal`
([context-and-primitives.md](context-and-primitives.md#ctxsignal-and-work-without-await)). The CLI aborts it on Ctrl+C
([cli.md](cli.md#ctrlc)).
