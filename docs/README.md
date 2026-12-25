# taskop architecture

How taskop works inside: what each part does, how the parts fit together and where to look next. The docs describe the
current code; the exact signatures live in the code and in the generated references
([commands](../packages/taskop-shell/REFERENCE.md), [operations](../packages/taskop-operations/REFERENCE.md)).
Installing taskop and a first config: the [repository README](../README.md) and [`examples/basic`](../examples/basic/README.md);
changing taskop itself: [CONTRIBUTING.md](../CONTRIBUTING.md).

## Reading order

1. [overview.md](overview.md) — what taskop is, concepts, the four packages and their dependency direction, your own
   commands and operations, core layers, the CLI and the core, a run's lifecycle.
2. [api.md](api.md) — the API for writing tasks: what `ctx` is and why every call takes it, how calls look (operations,
   primitives, tagged templates), what they return.
3. [config.md](config.md) — `defineConfig`: hosts, groups, modules, tasks, flows, preflight checks, vars; how the config
   is loaded and validated.
4. [context-and-primitives.md](context-and-primitives.md) — contexts and `ctx.signal`, primitives and operations, steps,
   `ensure` in depth (its flow, check mode, diffs, common mistakes), facts, deferred actions, `ask` and `log`.
5. [execution-and-transports.md](execution-and-transports.md) — how a command reaches a host: services, commands and
   `defineCommand`, transports (ssh, local, processes), ControlMaster, file transfer, `become`, reboot.
6. [shell-safety.md](shell-safety.md) — values passed as variables: what runs (`toScript`: a prologue of variables,
   the code referring to them) and what is only shown (`text`), where a value may go and the codes of the rejected
   positions, templates that pass and don't, `scriptArgument()`, `raw()`, what this doesn't protect against.
7. [runner.md](runner.md) — the plan and task runs, selection and order, `RunMode`, why a task didn't run, statuses,
   cancellation.
8. [events-and-reporting.md](events-and-reporting.md) — events, `RunState`, reporters, the text contract.
9. [interaction.md](interaction.md) — the `Interaction` port: who asks, `ask(ctx)`, requests, the queue, non-interactive
   runs and other frontends.
10. [secrets.md](secrets.md) — choosing where secrets come from, keys and templates, preload, masking, how secrets leak,
    local and remote sources.
11. [testing.md](testing.md) — what to test and what not, which tool for what, the `/testing` entries, testing a task,
    describing a host, step snapshots and scenarios for an operation, fixtures, good and bad practices.
12. [cli.md](cli.md) — the `taskop` binary: commands and options and how they map to the core, the terminal, reporters
    and the log file, message catalogs, Ctrl+C, exit codes.

Docs 2–11 describe the code in its own terms (`mode.check`, `selection.hosts`): the core, and in shell-safety.md the
shell layer under it; only cli.md speaks in flags.

## References

The exact API, for writing tasks (its overall shape: [api.md](api.md); `ensure`, check mode and diffs:
[context-and-primitives.md](context-and-primitives.md#idempotency-and-ensure)):

- [operations reference](../packages/taskop-operations/REFERENCE.md) — every built-in operation (`file`, `apt`,
  `systemd`, `docker`, `ufw`, …) and secret source: signatures, options, results, examples;
- [commands reference](../packages/taskop-shell/REFERENCE.md) — the command catalog for `invoke(ctx, command, args)`:
  what each runs and what it returns;
- [shell-safety.md](shell-safety.md) — what may go into `${}` of `rawShell`, `remote` and `local`, and the
  `shell.interpolation.*` and `shell.value.*` codes;
- the package READMEs — [`taskop`](../packages/taskop/README.md) (the CLI), [`taskop-core`](../packages/taskop-core/README.md),
  [`taskop-operations`](../packages/taskop-operations/README.md), [`taskop-shell`](../packages/taskop-shell/README.md).

## Conventions

- **Links between docs** are relative to this folder (`config.md`, `runner.md#modes`).
- **Links to code** start with `../packages/<package>/` — `../packages/taskop-core/src/…`, `../packages/taskop/src/…`.
- Code is linked, not copied: a doc names the file to read next instead of repeating its types. Examples use generic
  names (`web1`, `app`, `deploy`, `app.example.com`) and follow the real signatures.
- **Keep the docs true.** A change that affects what a doc says — a name, an option, a default, a behavior — updates
  the doc in the same change.
