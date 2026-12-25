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

## Next

- [files-and-ensure](../files-and-ensure/README.md) — tasks that change something: files, directories, lines in a
  file someone else owns, a directory tree, an operation of your own built on `ensure`, and tests.
- [local-and-secrets](../local-and-secrets/README.md) — keys and passwords made on your machine and kept out of the
  log, a question a `--var` can answer, and a secret prepared locally for a server.
- [docker-compose-deploy](../docker-compose-deploy/README.md) — an app deployed with docker compose: a registry login,
  the compose plan, a healthcheck, and the way back to the previous release.
- [server-baseline](../server-baseline/README.md) — the first setup of a new server: packages, a deploy user, a
  firewall and sshd hardening, without locking yourself out.
- [multi-host-flow](../multi-host-flow/README.md) — several hosts in groups: vars per host, a flow, preflight checks
  and a rolling deploy.
- [docs/how-to.md](../../docs/how-to.md) — the ground of the first two examples step by step, starting from this config.
