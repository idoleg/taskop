# taskop

**Set up and maintain your servers with plain TypeScript.**

taskop is a small tool for people who look after a handful of servers: a VPS for side projects, a few app hosts, a
home lab. You describe the work as TypeScript functions, and taskop runs them over SSH: installs packages, writes
configs, restarts services, deploys containers. There is nothing to install on the servers and no YAML to learn: if
you can write a function, you can write a task.

> **Pre-1.0.** taskop works and is used, but the API may still change between minor versions. The packages are not on
> npm yet: until the first release, try it from a clone of this repository with [`examples/basic`](examples/basic/README.md).

## A taste

Two web servers, nginx on both, and a site config that differs per host. `taskop.config.ts`:

```ts
import { defer, defineConfig, defineDeferredAction, defineGroup, defineHost, defineModule, defineTask } from 'taskop-core';
import { apt, file, systemd } from 'taskop-operations';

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

`web1` was set up last week; `web2` is fresh. Run the module with `--diff` to see what changes:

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

## What you get

- **It's just TypeScript.** The config, the tasks and the templates are code: types, autocompletion, refactoring,
  your own helpers and npm packages. Node loads `taskop.config.ts` itself, no build step.
- **Nothing on the servers.** Commands go through your system `ssh`, so `~/.ssh/config`, ssh-agent and jump hosts
  work as they do in your terminal. Hosts need only `bash`; connections are reused within a run and can be kept
  between runs.
- **Safe to run again.** The built-in operations — `file`, `apt`, `systemd`, `docker`, `ufw`, `sysctl` and
  [more](packages/taskop-operations/README.md#whats-included) — read the host first and change only what differs.
  Your own steps get the same with `ensure(ctx, { name, check, apply })`.
- **Look before you leap.** Every run starts with a plan you see before anything connects. `--check` shows what would
  change without changing it, `--diff` adds the diffs; a task marked `dangerous` asks for confirmation first.
- **Many hosts, one command.** Hosts and groups, per-host vars, dependencies between tasks, and flows for recurring
  jobs (`taskop run @setup`). Pick what to run with `taskop run nginx:site --hosts web2`.
- **Do things once.** Deferred actions collect requests from all tasks and run once per host at the end: restart
  nginx once, however many configs changed.
- **Secrets stay secret.** Read them from environment variables, 1Password or your own source; registered values are
  masked in the console, the run log and error messages.
- **Testable.** Run a task or an operation in vitest against a fake host, and pin the commands it sends with step
  snapshots ([testing](docs/testing.md)).
- **A log of every run.** Each run writes all of its events to `.taskop/logs/` — commands, output, diffs, timings —
  to look into later (keep `.taskop/` out of git).
- **Grows with you.** Start with plain `` remote(ctx)`…` `` commands; wrap a program in a typed command with
  `defineCommand` and your own reusable API with `defineOperation`, built the same way as the built-in ones.

What taskop is not: a desired-state engine like Terraform (no state file), a CI system (runs start from your
machine), or a provisioning tool (servers already exist and answer over SSH). More in the
[overview](docs/overview.md).

## Install

After the first release (until then, use a clone of this repository and [`examples/basic`](examples/basic/README.md)):

```bash
npm install --save-dev taskop taskop-core taskop-operations taskop-shell
```

Later, when tasks declare typed vars, add `typebox` too. You need Node
`>=22.18.0` on macOS or Linux; the servers run Linux with `bash`. `become: true` runs commands through `sudo -n`, so
that user needs passwordless sudo. Then:

```bash
npx taskop list                      # hosts, groups and tasks of the config
npx taskop run nginx --check --diff  # what would change; changes nothing
npx taskop run nginx                 # do it
```

## Let your coding agent write the tasks

taskop is plain TypeScript with typed APIs and detailed docs, which is exactly what coding agents are good with.
Point yours (Claude Code, Codex, Cursor, …) at the docs and describe your servers:

```
Read the taskop docs, starting from https://github.com/idoleg/taskop/tree/main/docs
(the references of the operations and commands are linked from there).
Write a taskop.config.ts for my servers: <hosts and how you reach them>.
Tasks: <what should be on them — packages, users, firewall, services, deployments>.
Use the built-in operations where they fit, keep tasks idempotent, and read
secrets from environment variables.
```

Then read the plan and the diffs with `taskop run <module> --check --diff` before letting it change anything.

## Learn more

- [docs/](docs/README.md) — how taskop works: the config, tasks and primitives, the runner, secrets, testing, the CLI.
- The packages:

  | Package | What it is |
  |---------|------------|
  | [`taskop`](packages/taskop/README.md) | The `taskop` CLI: commands, the console output, the run log. |
  | [`taskop-core`](packages/taskop-core/README.md) | The engine: `define*` for the config, the primitives tasks call, the plan, the runner, transports. |
  | [`taskop-operations`](packages/taskop-operations/README.md) | Built-in idempotent operations and secret sources ([reference](packages/taskop-operations/REFERENCE.md)). |
  | [`taskop-shell`](packages/taskop-shell/README.md) | Shell commands from safe templates and the parsing of their output ([reference](packages/taskop-shell/REFERENCE.md)). |

- [examples/basic](examples/basic/README.md) — a small working config to start from.
- [CONTRIBUTING.md](CONTRIBUTING.md) — setting up the repository and sending changes.

## License

[MIT](LICENSE)
