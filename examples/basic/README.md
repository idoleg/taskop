# Basic example

A small [`taskop.config.ts`](taskop.config.ts): a `system` module with two read-only tasks — `kernel` runs
`taskop-shell`'s `uname` command through `invoke`, `uptime` runs a plain command with `remote` — on `localHost`, the
machine running taskop. Nothing is changed, with or without `--check`.

From a clone of the repository, after `pnpm install` and `pnpm build` in its root:

```bash
cd examples/basic
pnpm taskop list                     # the config's hosts and tasks
pnpm taskop run system --check       # what the module would do: here, the same as a real run
pnpm taskop run system:kernel        # one task
```

The run prints the plan, the tasks of each host with their messages and a summary, and writes a log of the run to
`.taskop/logs/` ([the run log](../../docs/cli.md#the-run-log)).

## On a server

The config also defines `web1`, a host reached over SSH (`deploy@203.0.113.10`). No task runs there until you put your
own address and user into its `connection` and add it to the module's hosts (`hosts: [localHost, web1]`); then
`pnpm taskop run system --check --hosts web1` runs the same read-only tasks on it through the system `ssh`.

Every field of the config is described in [docs/config.md](../../docs/config.md), and the CLI in
[docs/cli.md](../../docs/cli.md).
