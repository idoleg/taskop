# Deploying with docker compose

An app from a private registry, run by docker compose on `web1`. Three tasks in the module `app`:

| Task | What it shows |
|------|---------------|
| [`app:login`](src/tasks.ts) | `docker(ctx).login` with a password from the environment of your machine ([`registry.ts`](src/registry.ts)): it goes through stdin, is masked in the output and the log, and the login is `ok` when the stored credentials already match. |
| [`app:files`](src/tasks.ts) | `.env` from `composeEnvFile` and `compose.yml` from a template ([`compose-file.ts`](src/compose-file.ts)), both with `file(ctx).content`; `compose.yml` is checked with `docker compose config` before it replaces the working one. |
| [`app:up`](src/tasks.ts) | `docker(ctx).compose`: a dry run first, and `up --wait` only when compose would change something, with the plan and its reasons in the output; then `wait(ctx).http` on the health URL. |

The release is the var `tag` (`1.4.2` in [`taskop.config.ts`](taskop.config.ts)); `--var tag=…` deploys another one.
`REGISTRY_PASSWORD` is a preflight check of the module (`createEnvSecrets`): without it the run stops before anything
on the host is touched.

## Running it

Put your server into `web1` in [`taskop.config.ts`](taskop.config.ts): its `deploy` user has to be in the `docker`
group and own `/srv/app`. Then, from a clone of the repository, after `pnpm install` and `pnpm build` in its root:

```bash
cd examples/docker-compose-deploy
export REGISTRY_PASSWORD=…                   # or read it from your password manager

pnpm taskop run app --check --diff           # what would change in the files
pnpm taskop run app:files --diff             # upload the files; nothing is restarted yet
pnpm taskop run app:up --check               # what compose would recreate, and why
pnpm taskop run app                          # deploy
```

The output below was captured with [`runCli`](../../packages/taskop/src/cli/run-cli.ts) on a fake runtime, against
the fake server of [`app-host.fake.ts`](src/app-host.fake.ts), which runs `1.4.1` and answers like Docker would: a real
run needs a registry and a server. That is why every duration is `0ms`.

### 1. The files: `--check --diff`

The new tag is one line of `compose.yml`; `.env` is already right.

```
$ pnpm taskop run app --check --diff
Config taskop.config.ts loaded in 0 ms (node)
Plan (--check --diff):
  [web1] app:login, app:files, app:up
  preflight: registry

  vars:
    tag       1.4.2  config
    logLevel  info   default app:files

[web1] connected, new connection  0ms

[web1] ▶ app:login
[web1]   ✓ docker login registry.example.com  ok  0ms
[web1] ✓ app:login  ok  0ms

[web1] ▶ app:files
[web1]   ✓ file /srv/app/.env  ok  0ms
[web1]   ~ file /srv/app/compose.yml  would-change  0ms
[web1]     --- /srv/app/compose.yml
[web1]     +++ /srv/app/compose.yml
[web1]     @@ -1,7 +1,7 @@
[web1]      services:
[web1]        web:
[web1]     -    image: registry.example.com/app/web:1.4.1
[web1]     +    image: registry.example.com/app/web:1.4.2
[web1]          env_file: .env
[web1]          ports:
[web1]            - "127.0.0.1:8080:8080"
[web1]          healthcheck:
[web1] ~ app:files  would-change  0ms

[web1] ▶ app:up
[web1]   ✓ docker compose up /srv/app  ok  0ms
[web1]   ✓ wait http http://127.0.0.1:8080/health → 200  ok  0ms
[web1] ✓ app:up  ok  0ms
[web1] ■ would-change  0ms

Summary:
  [web1] ~ tasks: ok=2  changed=0  would-change=1  skipped=0  failed=0  0ms
Total time: 0ms
Log: .taskop/logs/2026-12-25T15-40-36.433Z-app.ndjson
```

`app:up` says `ok` here, and that is not a mistake: compose plans against the files that are on the server now, and
`--check` hasn't written the new ones. To see what compose would do with the new files, upload them first: compose
doesn't watch them, so nothing restarts until `up`.

### 2. The plan of compose

```
$ pnpm taskop run app:files --diff
…
[web1]   ✓ file /srv/app/compose.yml  changed  0ms
…

$ pnpm taskop run app:up --check
Config taskop.config.ts loaded in 0 ms (node)
Plan (--check):
  [web1] app:up
  preflight: registry
  ⚠ `app:up` depends on `app:login`, `app:files`, but they are not selected — add them or run with `--with-deps`

[web1] connected, new connection  0ms

[web1] ▶ app:up
[web1]   Plan of docker compose /srv/app
[web1]   Action    What       Name                                Why
[web1]   pull      image      registry.example.com/app/web:1.4.2
[web1]   recreate  container  app-web-1                           config or env of the service
[web1]   ~ docker compose up /srv/app  would-change  0ms
[web1]   ✓ wait http http://127.0.0.1:8080/health → 200  ok  0ms
[web1] ~ app:up  would-change  0ms
[web1] ■ would-change  0ms

Summary:
  [web1] ~ tasks: ok=0  changed=0  would-change=1  skipped=0  failed=0  0ms
Total time: 0ms
Log: .taskop/logs/2026-12-25T15-40-36.452Z-app_up.ndjson
```

The reasons come from comparing the config hash of each service with the label of its container, and the image the
tag points to with the image the container runs: `config or env of the service` here, since the image name is part of
the service's config. The same plan is available without running `up` through `docker(ctx).composePlan`. The warning
is expected: `app:up` was selected alone, on purpose.

### 3. Deploy, then again

```
$ pnpm taskop run app
…
[web1] ▶ app:up
[web1]   Plan of docker compose /srv/app
[web1]   Action    What       Name                                Why
[web1]   pull      image      registry.example.com/app/web:1.4.2
[web1]   recreate  container  app-web-1                           config or env of the service
[web1]     │  Container app-web-1 Recreate 
[web1]     │  Container app-web-1 Recreated 
[web1]     │  Container app-web-1 Healthy 
[web1]     docker compose up  0ms
[web1]   ✓ docker compose up /srv/app  changed  0ms
[web1]   ✓ wait http http://127.0.0.1:8080/health → 200  ok  0ms
[web1] ✓ app:up  changed  0ms
[web1] ■ changed  0ms

Summary:
  [web1] ✓ tasks: ok=2  changed=1  skipped=0  failed=0  0ms
```

`up --wait` returns once the healthcheck of `compose.yml` passes, and `wait(ctx).http` then asks the app itself from
the server. A second run plans nothing, runs no `up`, and is all `ok`:

```
$ pnpm taskop run app
…
[web1] ▶ app:up
[web1]   ✓ docker compose up /srv/app  ok  0ms
[web1]   ✓ wait http http://127.0.0.1:8080/health → 200  ok  0ms
[web1] ✓ app:up  ok  0ms
[web1] ■ ok  0ms

Summary:
  [web1] ✓ tasks: ok=3  changed=0  skipped=0  failed=0  0ms
```

## When the new release is broken

If the new container never gets healthy, `up --wait` fails once its healthcheck runs out of retries (at most after the
two minutes of `wait: '2m'`), and so does the task:

```
[web1] ▶ app:up
[web1]   Plan of docker compose /srv/app
[web1]   Action    What       Name                                Why
[web1]   pull      image      registry.example.com/app/web:1.4.2
[web1]   recreate  container  app-web-1                           config or env of the service
[web1]     │  Container app-web-1 Recreated 
[web1]     │  Container app-web-1 Error 
[web1]     │ container app-web-1 is unhealthy
[web1]     docker compose up  0ms exit 1
[web1]   ✗ docker compose up /srv/app  failed  0ms
[web1] ✗ app:up  failed  0ms
[web1]   CommandFailedError: Command `docker compose up` on web1 exited with code 1: cd /srv/app && docker compose  up -d --remove-orphans --quiet-pull --pull missing --wait --wait-timeout 120
[web1]   Container app-web-1 Recreated 
[web1]    Container app-web-1 Error 
[web1]   container app-web-1 is unhealthy
[web1] ■ failed  0ms
```

taskop has no automatic rollback, and this example doesn't pretend to have one. By then compose has already replaced
the old container: the new one keeps running unhealthy, and `compose.yml` names the new tag. The way
back is the same deploy with the previous tag:

```bash
pnpm taskop run app --var tag=1.4.1
```

It writes `compose.yml` with `1.4.1` again, compose recreates the container from the image that is still on the server
unless it was pruned (`pull: 'missing'` then doesn't even ask the registry; a pruned one is pulled again), and the health checks run as for any deploy. Once the previous tag
works, change `tag` in the config too, so that the next plain `pnpm taskop run app` doesn't bring the broken release
back.

## Tests

[`tasks.test.ts`](src/tasks.test.ts) runs each task with `runTestTask` against the fake server, in its different states:
the login with the password only in stdin and masked in the events; a new tag that changes only `compose.yml`; no `up`
when compose plans nothing; the plan with its reasons and `up` for new files; only the plan in check mode; a failed
`up` that stops before the health URL.

```bash
pnpm test:run
```
