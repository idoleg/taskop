# taskop

[![CI](https://github.com/idoleg/taskop/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/idoleg/taskop/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/taskop)](https://www.npmjs.com/package/taskop)
[![License: MIT](https://img.shields.io/github/license/idoleg/taskop)](LICENSE)

**Set up and maintain your servers with plain TypeScript.**

taskop is a small tool for people who look after a handful of servers: a VPS for side projects, a few app hosts, a
home lab. You describe the work as TypeScript functions, and taskop runs them over SSH: installs packages, writes
configs, restarts services, deploys containers. There is nothing to install on the servers and no YAML to learn: if
you can write a function, you can write a task.

> **Pre-1.0.** taskop works and is in real use, but the API may still change between minor versions. To try it
> without a server of your own, start from [`examples/basic`](examples/basic/README.md): its tasks only read.

![taskop run nginx: a preview with --check --diff, then the run that installs nginx on web2](docs/assets/taskop-demo.gif)

## Why taskop

**The problem.** Your servers drift. A package here, a config edit there, a fix you made at 2 a.m. and forgot about.
You want the setup written down as code that brings every server to the same state — and that you can run again and
again without breaking anything that is already right.

**The idea.** You write a config with your hosts and the tasks for them, in TypeScript. Tasks are ordinary async
functions built from idempotent operations: "this file has this content", "these packages are installed", "this
service is running". Everything is typed, so your editor knows every option and catches mistakes before a server does.

**Day to day.** There is nothing to compile: Node runs your `taskop.config.ts` as it is, so every run uses the
code you have right now. Preview what would change, apply it, and run it again any time: only what drifted is
changed. Here is what that looks like.

## A quick look

Two web servers, nginx on both, and a site config that differs per host. `taskop.config.ts`:

```ts
import { defer, defineConfig, defineDeferredAction, defineGroup, defineHost, defineModule, defineTask } from 'taskop-core';
import { apt, file, systemd } from 'taskop-operations';

// your servers: address and SSH user (keys come from ssh-agent and ~/.ssh/config, never from the config)
const web1 = defineHost({ name: 'web1', connection: { host: '203.0.113.10', user: 'deploy', become: true } });
const web2 = defineHost({ name: 'web2', connection: { host: '203.0.113.11', user: 'deploy', become: true } });
const web = defineGroup({ name: 'web', hosts: [web1, web2] });

// a template is just a function
const nginxSite = (domain: string): string => `server {
	listen 80;
	server_name ${domain};
	root /srv/app;
}
`;

// runs once per host at the end, and only if some task asked for it
const restartNginx = defineDeferredAction({
	name: 'restart-nginx',
	run: async (ctx) => {
		await systemd(ctx).restart('nginx');
	},
});

const packagesTask = defineTask({
	name: 'packages',
	run: async (ctx) => {
		await apt(ctx).packages(['nginx']);
	},
});

const siteTask = defineTask({
	name: 'site',
	dependsOn: [packagesTask],
	run: async (ctx) => {
		const result = await file(ctx).content({
			path: '/etc/nginx/sites-enabled/app.conf',
			content: nginxSite(`${ctx.host.name}.example.com`),
		});

		if (result.changed) {
			defer(ctx, restartNginx);
		}
	},
});

export default defineConfig({
	hosts: [web1, web2],
	groups: [web],
	modules: [defineModule({ name: 'nginx', hosts: web, tasks: [packagesTask, siteTask] })],
});
```

`web1` was set up last week; `web2` is fresh. First preview, then apply:

```bash
npx taskop run nginx --check --diff   # what would change on each host; changes nothing
npx taskop run nginx --diff           # apply, showing the diffs
```

The second run prints:

```
$ npx taskop run nginx --diff
Config taskop.config.ts loaded in 180 ms (node)
Plan (--diff):
  [web1] nginx:packages, nginx:site
  [web2] nginx:packages, nginx:site

[web1] connected, new connection  410ms
[web2] connected, new connection  450ms

[web1] ▶ nginx:packages
[web1]   ✓ apt packages: nginx  ok  85ms
[web1] ✓ nginx:packages  ok  85ms

[web1] ▶ nginx:site
[web1]   ✓ file /etc/nginx/sites-enabled/app.conf  ok  60ms
[web1] ✓ nginx:site  ok  60ms
[web1] ■ ok  145ms

[web2] ▶ nginx:packages
[web2]     │ Reading package lists...
[web2]     │ Setting up nginx (1.24.0-2ubuntu7.1) ...
[web2]     apt-get install  6.8s
[web2]   ✓ apt packages: nginx  changed  6.9s
[web2] ✓ nginx:packages  changed  6.9s

[web2] ▶ nginx:site
[web2]   ✓ new file /etc/nginx/sites-enabled/app.conf  changed  140ms
[web2]     --- /etc/nginx/sites-enabled/app.conf
[web2]     +++ /etc/nginx/sites-enabled/app.conf
[web2]     @@ -1,0 +1,5 @@
[web2]     +server {
[web2]     +	listen 80;
[web2]     +	server_name web2.example.com;
[web2]     +	root /srv/app;
[web2]     +}
[web2] ✓ nginx:site  changed  140ms
[web2] ▶ deferred restart-nginx
[web2]   systemctl  310ms
[web2] ✓ deferred restart-nginx  changed  310ms
[web2] ■ changed  7.4s

Summary:
  [web1] ✓ tasks: ok=2  changed=0  skipped=0  failed=0  145ms
  [web2] ✓ tasks: ok=0  changed=3  skipped=0  failed=0  7.4s  deferred: restart-nginx
Total time: 8.4s
Log: .taskop/logs/2026-12-25T00-08-59.821Z-nginx.ndjson
```

`web1` is already in shape, so nothing is touched there and nginx keeps running. On `web2` nginx is installed, the
site is written, and nginx is restarted once at the end. Run it again and both hosts say `ok`.

## How idempotency works

The built-in operations are built on one primitive, `ensure`: `check` reads the host, and `apply` runs only when the
check says the state is wrong. Your own steps use it the same way:

```ts
import { defineConfig, defineHost, defineModule, defineTask, ensure, remote } from 'taskop-core';

// your server: address and SSH user
const web1 = defineHost({ name: 'web1', connection: { host: '203.0.113.10', user: 'deploy', become: true } });

const timezoneTask = defineTask({
	name: 'timezone',
	run: async (ctx) => {
		await ensure(ctx, {
			name: 'timezone UTC',
			// read-only: runs in --check too
			check: async () => {
				const { stdout } = await remote(ctx, { readOnly: true })`timedatectl show --property=Timezone --value`;

				return stdout.trim() === 'UTC';
			},
			// never called in --check, nor when check() is true
			apply: async () => {
				await remote(ctx)`timedatectl set-timezone UTC`;
			},
		});
	},
});

export default defineConfig({
	hosts: [web1],
	modules: [defineModule({ name: 'base', hosts: web1, tasks: [timezoneTask] })],
});
```

`--check` runs the check and stops there: the step is `~ would-change`, and nothing on the host is touched.

```
$ npx taskop run base --check
Config taskop.config.ts loaded in 170 ms (node)
Plan (--check):
  [web1] base:timezone

[web1] connected, new connection  420ms

[web1] ▶ base:timezone
[web1]   ~ timezone UTC  would-change  75ms
[web1] ~ base:timezone  would-change  75ms
[web1] ■ would-change  75ms

Summary:
  [web1] ~ tasks: ok=0  changed=0  would-change=1  skipped=0  failed=0  75ms
Total time: 495ms
Log: .taskop/logs/2026-12-25T00-42-27.312Z-base.ndjson
```

Without `--check`, `apply` runs and the step is `changed`:

```
$ npx taskop run base
Config taskop.config.ts loaded in 170 ms (node)
Plan:
  [web1] base:timezone

[web1] connected, new connection  410ms

[web1] ▶ base:timezone
[web1]     $ timedatectl set-timezone UTC  130ms
[web1]   ✓ timezone UTC  changed  210ms
[web1] ✓ base:timezone  changed  210ms
[web1] ■ changed  210ms

Summary:
  [web1] ✓ tasks: ok=0  changed=1  skipped=0  failed=0  210ms
Total time: 620ms
Log: .taskop/logs/2026-12-25T00-42-31.804Z-base.ndjson
```

Run it again and the check passes: `✓ timezone UTC  ok`, `apply` is not called. Give `ensure` a `diff` too and
`--diff` prints it under the step, as `file(ctx).content` does above (the built-in `timezone(ctx).set('UTC')` is the
same step over a typed command). For the whole flow, check mode, diffs and common mistakes, see
[docs/context-and-primitives.md](docs/context-and-primitives.md#idempotency-and-ensure).

## What you get

- **It's just TypeScript.** The config, the tasks and the templates are code: types, autocompletion, refactoring,
  your own helpers and npm packages.
- **Nothing on the servers.** Commands go through your system `ssh`, so `~/.ssh/config`, ssh-agent and jump hosts
  work as they do in your terminal. Hosts need only `bash`; connections are reused within a run and can be kept
  between runs.
- **Safe to run again.** The built-in operations — `file`, `apt`, `systemd`, `docker`, `ufw`, `sysctl` and
  [more](packages/taskop-operations/README.md#whats-included) — read the host first and change only what differs.
  You get the same for your own steps with `ensure(ctx, { name, check, apply })`.
- **Look before you leap.** Every run starts with a plan you see before anything connects. `--check` shows what would
  change without changing it, `--diff` adds the diffs; a task marked `dangerous` asks for confirmation first.
- **Many hosts, one command.** Hosts and groups, per-host vars, dependencies between tasks, and flows for recurring
  jobs (`taskop run @setup`). Pick what to run with `taskop run nginx:site --hosts web2`.
- **Do things once.** Deferred actions collect requests from all tasks and run once per host at the end: restart
  nginx once, however many configs changed.
- **Your machine is a host too.** Tasks on `localHost` run on your computer, with no SSH: generate keys and passwords,
  render files, call a cloud CLI. Any task can also run a command locally with `` local(ctx)`…` ``, next to its
  remote work.
- **Secrets stay secret.** Read them from environment variables, 1Password or your own source; registered values are
  masked in the console, the run log and error messages.
- **Testable.** Run a task or an operation in vitest against a fake host, and pin the commands it sends with step
  snapshots ([testing](docs/testing.md)).
- **A log of every run.** Each run writes all of its events to `.taskop/logs/` — commands, output, diffs, timings —
  so you can look into them later (keep `.taskop/` out of git).
- **Grows with you.** Start with plain `` remote(ctx)`…` `` commands; wrap a program in a typed command with
  `defineCommand` and your own reusable API with `defineOperation`, built the same way as the built-in ones.

What taskop is not: a desired-state engine like Terraform (no state file), a CI system (runs start from your
machine), or a provisioning tool (servers already exist and answer over SSH). More in the
[overview](docs/overview.md).

## Install

```bash
npm install taskop taskop-core taskop-operations taskop-shell
```

If your tasks declare typed vars, also add `typebox`. You need Node `>=22.18.0` on macOS or Linux; the servers run
Linux with `bash`. `become: true` runs commands through `sudo -n`, so the SSH user needs passwordless sudo. The four
packages are released together with the same version; their changes are in each package's `CHANGELOG.md`. Call the
CLI as `npx taskop` (or without the prefix — [running it](docs/cli.md#running-it)); a global install doesn't work.

## The CLI at a glance

With the config from [A quick look](#a-quick-look) (hosts `web1` and `web2`, group `web`, module `nginx` with tasks
`packages` and `site`):

```bash
npx taskop list                             # kept connections, hosts and groups, tasks; --tree groups tasks by module
npx taskop run nginx --check --diff         # what would change, with diffs; changes nothing
npx taskop run nginx                        # every task of the module on its hosts
npx taskop run nginx:site --hosts web2      # one task on one host
npx taskop run '*:site'                     # the task named site in every module (also nginx:*, @flow for a flow)
npx taskop exec 'uptime' --hosts web        # one shell command on a group; --hosts is required
npx taskop facts --hosts web1               # facts about the host: OS, memory, network, docker, …
npx taskop vars nginx --hosts web2          # vars as nginx's tasks would see them on web2
npx taskop disconnect                       # close the ssh connections kept between runs (defaults.keepConnections)
```

Every command takes `--config` and `--verbose`; `run` also takes `--tags`, `--step`, `--var key=value` and more. All
commands and options are in [docs/cli.md](docs/cli.md#commands).

## Let your coding agent write the tasks

taskop is plain TypeScript with typed APIs and detailed docs, which is exactly what coding agents work well with.
Point yours (Claude Code, Codex, Cursor, …) at the docs and describe your servers:

```
Read the taskop docs, starting from https://github.com/idoleg/taskop/tree/main/docs
(the operation and command references are linked from there).
Write a taskop.config.ts for my servers: <hosts and how you reach them>.
Tasks: <what should be on them — packages, users, firewall, services, deployments>.
Use the built-in operations where they fit, keep tasks idempotent, and read
secrets from environment variables.
```

Then read the plan and the diffs with `taskop run <module> --check --diff` before letting it change anything.

## Learn more

- [docs/how-to.md](docs/how-to.md) — step by step from a config and a host to your own command and operation, tests and secrets.
- [docs/](docs/README.md) — how taskop works: [the API for writing tasks](docs/api.md), the config, tasks and primitives, the runner, secrets, testing, the CLI.
- The packages:

  | Package | What it is |
  |---------|------------|
  | [`taskop`](packages/taskop/README.md) | The `taskop` CLI: commands, the console output, the run log. |
  | [`taskop-core`](packages/taskop-core/README.md) | The engine: `define*` for the config, the primitives tasks call, the plan, the runner, transports. |
  | [`taskop-operations`](packages/taskop-operations/README.md) | Built-in idempotent operations and secret sources ([reference](packages/taskop-operations/REFERENCE.md)). |
  | [`taskop-shell`](packages/taskop-shell/README.md) | Safe shell-command templates and output parsers ([reference](packages/taskop-shell/REFERENCE.md)). |

- [examples/basic](examples/basic/README.md) — a small working config to start from.
- [docs/how-to.md](docs/how-to.md) and [examples](examples/README.md) — from the first config to tasks that change files, an
  operation of your own and tests; a docker compose deploy, a new server's setup and several hosts with a flow.
- [CONTRIBUTING.md](CONTRIBUTING.md) — setting up the repository and submitting changes.

## License

[MIT](LICENSE)
