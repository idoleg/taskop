# Examples

Working configs, each a small project of its own with a README and the output of its runs. All but `basic` have tests
that need no server: the examples aimed at servers are tested against fakes, so you can read and change them before you
point them at a real host.

| Example | What it shows | Where it runs |
|---------|---------------|---------------|
| [basic](basic/README.md) | The smallest config: a module with two read-only tasks. Start here. | Your machine |
| [files-and-ensure](files-and-ensure/README.md) | `file(ctx)` operations, templates, an idempotent operation of your own with `ensure`, `defer` on `result.changed`. | Your machine, under `sandbox/` (Linux, or Docker on macOS) |
| [local-and-secrets](local-and-secrets/README.md) | Tasks on `localHost`, `local(ctx)`, questions a `--var` answers, values masked in the log. | Your machine; one task on a server |
| [docker-compose-deploy](docker-compose-deploy/README.md) | A registry login, `.env` and `compose.yml` from templates, `docker compose` with its plan, a health check, a rollback. | A server with Docker |
| [server-baseline](server-baseline/README.md) | The first setup of a new server: packages, hostname, a deploy user, ufw, sshd without locking yourself out. | A fresh Debian or Ubuntu server |
| [multi-host-flow](multi-host-flow/README.md) | Several hosts and groups, vars per host, task dependencies, a flow, preflight checks. | Three servers |

[docs/how-to.md](../docs/how-to.md) walks through the same ground step by step and quotes these examples.

## Running an example

From a clone of the repository, after `pnpm install` and `pnpm build` in its root:

```bash
cd examples/basic
pnpm taskop list                  # the config's hosts and tasks
pnpm taskop run system --check    # what a run would do, without changing anything
```

In the other examples `pnpm test:run` runs their tests.

The examples aimed at servers use placeholder hosts (`web1` at `203.0.113.10` and so on): put your own address and
user into the hosts in `taskop.config.ts` first. Each example's README says what else it needs.
