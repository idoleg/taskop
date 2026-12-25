# Several hosts, groups and a flow

An app on two web hosts and its database on a third, all in [`taskop.config.ts`](taskop.config.ts):

- **Hosts and groups.** `db1`, `web1` and `web2`, in the groups `db` and `web`. Modules take a group as their hosts:
  `db` runs on `db`, `web` on `web`.
- **Vars per host.** The config sets `appVersion`, `dbHost` and `minFreePercent` for everyone; a host var is stronger:
  `db1` needs more free space, `web2` has a smaller disk and runs the app on another port. Groups have no vars of their
  own, so the web hosts share one `webVars` object and `web2` overrides one of its values.
- **Dependencies and a flow.** `web:release` depends on `db:migrate` ([`tasks.ts`](src/tasks.ts)). The flow
  `@deploy` puts migrations, the release and a health check in one order, on the hosts of both groups.
- **Preflight checks** ([`checks.ts`](src/checks.ts)): the system of every host from `facts(ctx)`, and the free space
  of `/srv` from `probe(ctx).disk` against the host's `minFreePercent`. They run after connecting and before the first
  task, on every host of the plan; one failure anywhere and no task runs.
- **Rolling, one host at a time.** Hosts run one after another, in the order of `defineConfig({ hosts })`: `db1`, then
  `web1`, then `web2`. Each web host restarts the app only when its release changed and then waits for the health URL,
  so the next host starts only after the previous one answers. `--fail-fast` stops the run at the first failed host.

taskop runs hosts sequentially today, never in parallel (parallel runs are discussed in
[issue #4](https://github.com/idoleg/taskop/issues/4)). For a rolling deploy that is exactly what you want; for
something like an upgrade of many independent hosts it just takes longer.

## Running it

Put your servers into the hosts in [`taskop.config.ts`](taskop.config.ts). Then, from a clone of the repository, after
`pnpm install` and `pnpm build` in its root:

```bash
cd examples/multi-host-flow
pnpm taskop list                                        # hosts, groups, tasks and the flow
pnpm taskop run @deploy --hosts db,web2 --check --diff  # the canary first: what would change
pnpm taskop run @deploy --hosts db,web2                 # deploy the database and the canary
pnpm taskop run @deploy --fail-fast                     # the rest, one host at a time; the canary is already ok
```

Choosing hosts:

| Command | Runs on |
|---------|---------|
| `pnpm taskop run @deploy` | every host of the flow: `db1`, `web1`, `web2` |
| `pnpm taskop run @deploy --hosts db,web2` | `db1` and `web2`: names of groups and hosts mix freely |
| `pnpm taskop run web --hosts web1` | only the tasks of the module `web`, only on `web1` |
| `pnpm taskop run web:health --hosts all` | the health check on every host it is allowed on: `web1`, `web2` |
| `pnpm taskop run web:release --with-deps` | `db:migrate` on `db1` first, then the release on both web hosts |

Without `--with-deps`, `pnpm taskop run web:release` runs the release alone and warns that `db:migrate` was skipped:
the selection stays the whole truth about what runs. A flow doesn't need the flag, since its tasks are listed in it.

The output below was captured with [`runCli`](../../packages/taskop/src/cli/run-cli.ts) on a fake runtime, against
the fake servers of [`servers.fake.ts`](src/servers.fake.ts): a real run needs three servers. That is why every duration
is `0ms`.

### `list`

```
$ pnpm taskop list
Config taskop.config.ts loaded in 0 ms (node)
Hosts:
  db1
  web1
  web2  the canary
Groups: all (db1, web1, web2), db (db1), web (web1, web2)

Tasks:
  db:migrate . The database schema of the release
               hosts: db1  --var appVersion
  web:release  The release of the app; it restarts when the release changed
               hosts: web1, web2  --var appVersion  --var appPort  --var dbHost
  web:health . The app answers on its health URL
               hosts: web1, web2  --var appPort

Flows:
  @deploy — Migrations on the database, then the app on each web host in turn
    hosts: db1, web1, web2
    1. db:migrate
    2. web:release
    3. web:health
```

### The canary: `--hosts db,web2 --check --diff`

The plan shows each var with the level it comes from: `appPort` from `web2` itself, `minFreePercent` from the config
and from two hosts.

```
$ pnpm taskop run @deploy --hosts db,web2 --check --diff
Config taskop.config.ts loaded in 0 ms (node)
Plan of the flow @deploy (--check --diff):
  Migrations on the database, then the app on each web host in turn
  [db1] db:migrate
  [web2] web:release, web:health
  preflight: system (db1, web2), disk-space (db1, web2)

  vars:
    appVersion      2.3.0         config
    appPort         8081          host web2
    dbHost          203.0.113.12  config
    minFreePercent  15            config
    minFreePercent  25            host db1
    minFreePercent  10            host web2

[db1] connected, new connection  0ms
[web2] connected, new connection  0ms

[db1] ▶ db:migrate
[db1]   ~ schema 2.3.0  would-change  0ms
[db1] ~ db:migrate  would-change  0ms
[db1] ■ would-change  0ms

[web2] ▶ web:release
[web2]   ~ file /srv/app/release.env  would-change  0ms
[web2]     --- /srv/app/release.env
[web2]     +++ /srv/app/release.env
[web2]     @@ -1,3 +1,3 @@
[web2]     -APP_VERSION=2.2.4
[web2]     +APP_VERSION=2.3.0
[web2]      APP_PORT=8081
[web2]      DATABASE_HOST=203.0.113.12
[web2] ~ web:release  would-change  0ms

[web2] ▶ web:health
[web2]   ✓ wait http http://127.0.0.1:8081/health → 200  ok  0ms
[web2] ✓ web:health  ok  0ms
[web2] ■ would-change  0ms

Summary:
  [db1] ~ tasks: ok=0  changed=0  would-change=1  skipped=0  failed=0  0ms
  [web2] ~ tasks: ok=1  changed=0  would-change=1  skipped=0  failed=0  0ms
Total time: 0ms
Log: .taskop/logs/2026-12-25T15-50-23.717Z-deploy.ndjson
```

All the hosts connect first, and the preflight checks run on all of them, before the first task of the first host.

### The rest, with `--fail-fast`

Here the canary and the database are already done, and `web1` doesn't come back after its restart:

```
$ pnpm taskop run @deploy --fail-fast
…
[db1] ▶ db:migrate
[db1]   ✓ schema 2.3.0  ok  0ms
[db1] ✓ db:migrate  ok  0ms
[db1] ■ ok  0ms

[web1] ▶ web:release
[web1]   ✓ file /srv/app/release.env  changed  0ms
[web1]   systemctl  0ms
[web1] ✓ web:release  changed  0ms

[web1] ▶ web:health
[web1]   ✗ wait http http://127.0.0.1:8080/health → 200  failed  0ms
[web1] ✗ web:health  failed  0ms
[web1]   WaitTimeoutError: Gave up waiting: wait http http://127.0.0.1:8080/health → 200 (attempts: 60)
[web1] ■ failed  0ms
[web2] - web:release  skipped (run aborted)
[web2] - web:health  skipped (run aborted)
[web2] ■ skipped  0ms

Summary:
  [db1] ✓ tasks: ok=1  changed=0  skipped=0  failed=0  0ms
  [web1] ✗ tasks: ok=0  changed=1  skipped=0  failed=1  0ms
      WaitTimeoutError: Gave up waiting: wait http http://127.0.0.1:8080/health → 200 (attempts: 60)
  [web2] - tasks: ok=0  changed=0  skipped=2  failed=0  0ms
Total time: 0ms
```

Without `--fail-fast`, a failed task stops only its own host, and `web2` would still run: right for independent
hosts, wrong for a rollout, where a broken release should stop at the first host it breaks. A real wait takes at least
its `timeout` (60 seconds here) before it gives up.

### A preflight check that fails

`db1` has 20% of its disk free and needs 25%. The check fails, and nothing runs anywhere:

```
$ pnpm taskop run @deploy
…
[db1] connected, new connection  0ms
[web1] connected, new connection  0ms
[web2] connected, new connection  0ms
✗ preflight disk-space [db1]: 20% of /srv is free, the plan needs 25%
[db1] - db:migrate  skipped (a preflight check failed)
[db1] ■ skipped  0ms
[web1] - web:release  skipped (a preflight check failed)
[web1] - web:health  skipped (a preflight check failed)
[web1] ■ skipped  0ms
[web2] - web:release  skipped (a preflight check failed)
[web2] - web:health  skipped (a preflight check failed)
[web2] ■ skipped  0ms

Summary:
  [db1] - tasks: ok=0  changed=0  skipped=1  failed=0  0ms
  [web1] - tasks: ok=0  changed=0  skipped=2  failed=0  0ms
  [web2] - tasks: ok=0  changed=0  skipped=2  failed=0  0ms
Preflight checks failed — no task ran
Total time: 0ms
```

`--preflight-only` runs just the checks, and `--skip-preflight` skips them with a warning.

## Tests

- [`config.test.ts`](src/config.test.ts) builds plans of the real config with `validateConfig` and `createPlan`, without
  any host: the order of `@deploy`, narrowing it with `--hosts`, where the preflight checks run, a dependency that is
  skipped with a warning or added with `withDeps`, and which level each var comes from.
- [`tasks.test.ts`](src/tasks.test.ts) runs the checks with `runTestCheck` and the tasks with `runTestTask` against the
  fake servers: enough or too little disk, a system that isn't Debian or Ubuntu, a migration only for an older schema,
  a restart only for a changed release, the health URL on the port of the host.

```bash
pnpm test:run
```
