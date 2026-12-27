# How-to: from a config to your own operation

A step-by-step path through taskop: a config with a host, a first task and check mode, a module with vars, your own
command and operation, tests, and secrets. Each step quotes working code from [`examples/`](../examples), which is
type-checked, linted and tested with the packages (`pnpm check`), so the snippets can't drift from the real API. The
reference docs go into the details; each step links to them.

You need a clone of the repository with `pnpm install` and `pnpm build` run in its root
([CONTRIBUTING.md](../CONTRIBUTING.md#setup)). Every example is a project of its own: run `pnpm taskop …` inside its
folder.

Contents: [1. A config and a host](#1-a-config-and-a-host) · [2. A first task and check mode](#2-a-first-task-and-check-mode) ·
[3. A module: tasks, hosts, vars](#3-a-module-tasks-hosts-vars) · [4. Your own command](#4-your-own-command) ·
[5. Your own operation](#5-your-own-operation) · [6. Testing](#6-testing) · [7. Secrets](#7-secrets) ·
[Next](#next)

## 1. A config and a host

The config is `taskop.config.ts`, a module whose default export is `defineConfig(…)`. A host is a name and how to
reach it over SSH. From [`examples/basic/taskop.config.ts`](../examples/basic/taskop.config.ts):

```ts
// A server over SSH: registered, so `taskop list` shows it and `--hosts web1` can name it, but no task runs there
// until it is added to the hosts of the module below. Commands go through the system `ssh`, so `~/.ssh/config` applies.
const web1 = defineHost({
	name: 'web1',
	// put your server here: its address and SSH user; keys come from ssh-agent and ~/.ssh/config
	connection: { host: '203.0.113.10', user: 'deploy' },
});
```

```ts
export default defineConfig({
	hosts: [web1],
	// `localHost` is the machine running taskop; make it `[localHost, web1]` to run the tasks on the server as well
	modules: [defineModule({ name: 'system', hosts: localHost, tasks: [kernelTask, uptimeTask] })],
});
```

`localHost` is the machine running taskop. It needs no SSH and isn't listed in `hosts`: a task runs there only when
its module (or the task) names it. That makes it the easiest place to try things.

```bash
cd examples/basic
pnpm taskop list
```

`connection` also takes `port`, `jumpHost`, `become` (commands through `sudo -n`) and a connect timeout. Groups, host
vars and everything else of the config are described in [config.md](config.md#hosts-and-groups).

## 2. A first task and check mode

A task is a name and an async `run(ctx)`. Everything it does goes through functions that take `ctx`, so the same code
runs on any host, in check mode, and in a test ([api.md](api.md#ctx)). The `uptime` task of the same config:

```ts
const uptimeTask = defineTask({
	name: 'uptime',
	description: 'How long the host has been up',
	run: async (ctx) => {
		// `readOnly`: the command changes nothing, so check mode runs it too
		const { stdout } = await remote(ctx, { readOnly: true })`uptime`;

		log(ctx).info(stdout.trim());
	},
});
```

`--check` is a dry run: commands marked `readOnly` run for real, everything else is reported as `would-change` and
skipped. A task that only reads runs the same either way:

```
$ pnpm taskop run system --check
Config taskop.config.ts loaded in 27 ms (node)
Plan (--check):
  [local] system:kernel, system:uptime

[local] connected, new connection  10ms

[local] ▶ system:kernel
[local]   kernel 27.2.0 on arm64
[local] ✓ system:kernel  ok  9ms

[local] ▶ system:uptime
[local]   16:00  up 14 days, 22:04, 1 user, load averages: 13.93 25.49 23.30
[local] ✓ system:uptime  ok  12ms
[local] ■ ok  23ms

Summary:
  [local] ✓ tasks: ok=2  changed=0  would-change=0  skipped=0  failed=0  23ms
Total time: 36ms
Log: .taskop/logs/2026-12-25T15-00-50.225Z-system.ndjson
```

Each value in a template stays exactly one argument: `` remote(ctx)`git -C /srv/app checkout ${release}` `` is safe
for any `release`. A command without shell syntax can also be an array of its words, here and in `local`:
`remote(ctx)(['git', '-C', '/srv/app', 'checkout', release])`; more in [shell-safety.md](shell-safety.md). What check
mode does exactly is described in [context-and-primitives.md](context-and-primitives.md#check-mode), and the run's
output and log in [cli.md](cli.md#what-the-console-shows).

## 3. A module: tasks, hosts, vars

A module groups tasks under a name and gives them default hosts; `taskop run app` runs all of them, `app:config` one.
Vars are the values tasks take from outside. [`examples/files-and-ensure`](../examples/files-and-ensure/README.md) lays
out a small app under a sandbox folder on `localHost`; its
[`taskop.config.ts`](../examples/files-and-ensure/taskop.config.ts):

```ts
import { defineConfig, defineModule, localHost } from 'taskop-core';

import { configTask, hostsTask, layoutTask, releaseTask } from './src/tasks.ts';

export default defineConfig({
	hosts: [],
	// config vars sit above the defaults of the tasks' schemas; host vars and `--var` override them
	vars: {
		// relative to this file; on a server the same tasks would take `/`
		root: 'sandbox',
	},
	modules: [
		defineModule({
			name: 'app',
			description: 'A small app laid out under the sandbox, the way it would be on a server',
			hosts: localHost,
			tasks: [layoutTask, configTask, hostsTask, releaseTask],
		}),
	],
});
```

A task declares the vars it reads as TypeBox schemas (`typebox` in your dependencies): they type the second argument
of `run`, are checked before the run starts, and give defaults. The `config` task of
[`src/tasks.ts`](../examples/files-and-ensure/src/tasks.ts) writes a file from a template and asks for a restart when
the file changed:

```ts
export const configTask = defineTask({
	name: 'config',
	description: 'The config of the app, rendered from a template',
	dependsOn: [layoutTask],
	vars: {
		root: Type.String(),
		port: Type.Number({ default: 8080 }),
	},
	run: async (ctx, { root, port }) => {
		const paths = appPaths(ctx, root);
		const result = await file(ctx).content({
			path: paths.config,
			content: appConfig({ domain: 'app.example.com', port }),
			mode: '0644',
		});

		// `changed` only: in check mode the result is `would-change`, and nothing is restarted for it
		if (result.changed) {
			defer(ctx, restartApp, paths.restartFile);
		}
	},
});
```

The template is a plain function ([`src/app-config.ts`](../examples/files-and-ensure/src/app-config.ts)), and
`restartApp` a deferred action that runs once per host at the end of the run, however many tasks asked for it
([`src/restart-app.ts`](../examples/files-and-ensure/src/restart-app.ts)).

```bash
cd examples/files-and-ensure
pnpm sandbox                                                   # a fresh sandbox to work on
pnpm taskop run app --check --diff                             # what would change, with diffs
pnpm taskop run app:config --with-deps --var port=9090 --diff  # one task and what it depends on, a var from the command line
```

`--with-deps` adds `app:layout`, which `config` depends on: without it, a fresh sandbox has no `tmp/` for the restart.

The file operations call GNU `stat`, `sha256sum` and `cp` on the host, so this example needs Linux as the machine
running taskop. On macOS, run it in Docker as [the example's README](../examples/files-and-ensure/README.md#running-it)
shows. On your own machine a task can also work with files directly through Node's `fs` API, the way the CLI does.

The plan lists every var with where its value came from (`config`, `default`, `--var`), and the example's README walks
through the runs with their output. The levels of vars, functions as vars and secrets as vars are described in
[config.md](config.md#vars); see [config.md](config.md#modules-and-tasks) and [runner.md](runner.md#the-plan) for
`dependsOn`, flows and selecting tasks.

## 4. Your own command

When you call the same program in several places, describe it once with `defineCommand` from `taskop-shell`: how to
build the call, how to read its answer, whether it changes anything. From
[`src/symlink-commands.ts`](../examples/files-and-ensure/src/symlink-commands.ts):

```ts
const NotASymlink = 1;

/** Where a symlink points, as written in it; `null` when nothing is at the path or it is not a symlink. */
export const readSymlink = defineCommand({
	name: 'readlink',
	readOnly: true,
	// readlink exits with 1 for a missing path or a regular file: an answer, not a failure
	exitCodes: [0, NotASymlink],
	build: (path: string) => rawShell`readlink -- ${path}`,
	parse: ({ stdout, exitCode }): string | null => (exitCode === NotASymlink ? null : stdout.trim()),
});

/** Points a symlink at `target`, replacing the link that was there. */
export const pointSymlink = defineCommand({
	name: 'ln -sfn',
	readOnly: false,
	// `-n`: a link to a directory is replaced, not followed into
	build: ({ path, target }: SymlinkOptions) => rawShell`ln -sfn -- ${target} ${path}`,
});
```

`invoke(ctx, readSymlink, path)` runs it on the host of `ctx` and returns `string | null`: the type comes from
`parse`, the argument's type from `build`. A read-only command runs in check mode too; a changing one is skipped
there, and `invoke` returns `{ executed: false }`. In `rawShell`, as in `remote`, each value stays exactly one
argument. All fields of a command are listed in
[the `defineCommand` contract](../packages/taskop-shell/README.md#the-contract-definecommand), and the built-in commands
in [the commands reference](../packages/taskop-shell/REFERENCE.md).

## 5. Your own operation

An operation is a reusable API over primitives, called like the built-in ones: `symlink(ctx).points({ … })`. Its
changing methods are built on `ensure`: `check` reads the host, `diff` says what would change, and `apply` runs only
when the check fails and never in check mode. From [`src/symlink.ts`](../examples/files-and-ensure/src/symlink.ts):

```ts
import { structuredPatch } from 'diff';
import { defineOperation, ensure, invoke } from 'taskop-core';
import type { StepResult } from 'taskop-core';
import { pathExists } from 'taskop-shell';

import { pointSymlink, readSymlink } from './symlink-commands.ts';
import type { SymlinkApi } from './symlink.types.ts';

const asLines = (target: string | null): string => (target === null ? '' : `${target}\n`);

/** Symlinks of the host, such as `current` pointing at the live release. Throws when a file or a directory is in the way. */
export const symlink = defineOperation((ctx): SymlinkApi => ({
	points: async ({ path, target }): Promise<StepResult> => {
		let current: string | null = null;

		return ensure(ctx, {
			name: `symlink ${path} → ${target}`,
			check: async () => {
				current = await invoke(ctx, readSymlink, path);

				// `ln -sfn` would put the link inside a directory and report a change on every run
				if (current === null && await invoke(ctx, pathExists, path)) {
					throw new Error(`${path} exists and is not a symlink: move it away first`);
				}

				return current === target;
			},
			diff: async () => Promise.resolve(structuredPatch(path, path, asLines(current), asLines(target))),
			apply: async () => {
				await invoke(ctx, pointSymlink, { path, target });
			},
		});
	},
}));
```

- `check` keeps what it read in `current`, and `diff` reuses it: `diff` and `apply` run after `check`.
- `check` refuses a file or a directory at the path: `ln -sfn` would create the link inside a directory, and the step
  would be `changed` on every run.
- `diff` is a `StructuredPatch` of the [`diff`](https://www.npmjs.com/package/diff) package (in your dependencies),
  computed only with `--diff`. It can describe anything as lines: here the old target against the new one.
- The result is a `StepResult`: `ok` when the link was right, `changed` after `apply`, `would-change` in check mode.

The `release` task uses it next to a built-in operation, and restarts the app only for a real change:

```ts
		const link = await symlink(ctx).points({ path: paths.current, target: `releases/${version}` });

		if (release.changed || link.changed) {
			defer(ctx, restartApp, paths.restartFile);
		}
```

With `--var version=1.1.0 --check --diff` the step prints `-releases/1.0.0` / `+releases/1.1.0` under it, as shown
in [the example's README](../examples/files-and-ensure/README.md#try-next). The flow of `ensure`, check mode, diffs and
the common mistakes are described in [context-and-primitives.md](context-and-primitives.md#idempotency-and-ensure),
operations in [the same doc](context-and-primitives.md#operations), and the levels from a plain command to an
operation in [overview.md](overview.md#your-own-commands-and-operations).

## 6. Testing

Tasks and operations are tested without a server: a fake transport stands for the host and answers commands by rules,
and the test checks what the code would do. The tools come from `taskop-core/testing` and `taskop-shell/testing`; the
example runs them with vitest ([`vitest.config.ts`](../examples/files-and-ensure/vitest.config.ts), script
`test:run`: `vitest run --typecheck`).

**An operation**, called on a test context ([`src/symlink.test.ts`](../examples/files-and-ensure/src/symlink.test.ts)).
A host state is a small named helper; `matches(command)` matches your own command's text:

```ts
// a real directory: not a symlink, but something is there
const hostWithDirectory = (): FakeTransport =>
	createFakeTransport()
		.on(matches(readSymlink), { exitCode: 1 })
		.on(matches(pathExists), { exitCode: 0 });

const hostWithLink = (target: string): FakeTransport =>
	createFakeTransport().on(matches(readSymlink), { stdout: `${target}\n` });
```

```ts
	it('leaves a link that already points at the target: ok, nothing changed', async () => {
		const transport = hostWithLink('releases/1.0.0');
		const { ctx } = createTestContext({ transport });

		const result = await symlink(ctx).points({ path: CurrentPath, target: 'releases/1.0.0' });

		expect(result.status).toBe('ok');
		expect(transport.texts().some(matches(pointSymlink))).toBe(false);
	});

	it('refuses a directory in the way instead of linking inside it', async () => {
		const transport = hostWithDirectory();
		const { ctx } = createTestContext({ transport });

		await expect(symlink(ctx).points({ path: CurrentPath, target: 'releases/1.0.0' })).rejects.toThrow('is not a symlink');
		expect(transport.texts().some(matches(pointSymlink))).toBe(false);
	});
```

**A task**, with `runTestTask`: it checks the given vars against the task's schemas, as a run would, and returns the
events and the deferred requests ([`src/tasks.test.ts`](../examples/files-and-ensure/src/tasks.test.ts)):

```ts
	it('writes a missing config and asks for a restart', async () => {
		const transport = createFakeTransport();
		const { deferredRequests } = await runTestTask(configTask, { transport, vars });

		expect(writtenContents(transport)).toEqual([ExpectedConfig]);
		expect(deferredRequests()).toMatchObject([{ action: { name: 'restart-app' }, payloads: ['/srv/app/tmp/restart.txt'] }]);
	});

	it('leaves a config that is already right: nothing written, no restart', async () => {
		const transport = hostWithFile(ExpectedConfig);
		const { deferredRequests } = await runTestTask(configTask, { transport, vars });

		expect(writtenContents(transport)).toEqual([]);
		expect(deferredRequests()).toEqual([]);
	});
```

A command without a rule succeeds with empty output: a missing file, here. Test the states that change what your code
does (missing, right, different), check mode, and the answers of your own commands; leave how the built-in operations
work internally to their own tests. See [testing.md](testing.md) for everything about testing.

## 7. Secrets

A secret is any value passed through `maskSecret(ctx, value)`: from then on it is `***` in every event, the console,
the run log and error messages. `ask(ctx).password` and the secret sources do it for you; `SecretValue`, the type it
returns, can't be put into a command line, where every user of the host could see it.
[`examples/local-and-secrets`](../examples/local-and-secrets/README.md) has three tasks around this. One of them, in
[`src/basic-auth.ts`](../examples/local-and-secrets/src/basic-auth.ts), runs on a server, hashes a password on your
machine with `local(ctx)` and writes only the hash:

```ts
export const basicAuthTask = defineTask({
	name: 'basic-auth',
	description: 'The password file nginx checks for app.example.com, hashed on this machine',
	run: async (ctx) => {
		await ensure(ctx, {
			name: `htpasswd ${HtpasswdPath}`,
			// a fresh salt gives a new hash on every run: the file is written once, remove it to set a new password
			check: async () => invoke(ctx, pathExists, HtpasswdPath),
			apply: async () => {
				const password = await ask(ctx).password({
					message: `A password for ${AdminUser} on app.example.com`,
					nonInteractiveHint: 'Run it in a terminal: the password is asked, never passed as a var',
				});
				// on this machine: the password goes in through stdin, the hash comes back only in the result;
				// APR1 because the LibreSSL `openssl` of macOS has no `-6`, and nginx reads both
				const { stdout } = await local(ctx, {
					readOnly: true,
					input: `${password}\n`,
					secretStdout: true,
				})`openssl passwd -apr1 -stdin`;
				const hash = maskSecret(ctx, stdout.trim());

				await file(ctx).content({
					path: HtpasswdPath,
					content: `${AdminUser}:${hash}\n`,
					mode: '0640',
					owner: 'root:www-data',
				});
			},
		});
	},
});
```

- The password goes to `openssl` through stdin (`input`), never as an argument.
- `secretStdout: true` keeps the hash out of the events while it is read; `maskSecret` registers it before it is used,
  so even `--diff` shows the new file as `admin:***`.
- The file is written once: to change the password, remove the file and run the task again. Since `check` only tests
  that the file exists, drift in its owner, mode or user name isn't corrected.
- Values the user has to copy, such as a generated key pair, go through `log(ctx).values` with `secret: true`: shown
  in the terminal, masked in the log ([`src/keys.ts`](../examples/local-and-secrets/src/keys.ts)).

A test of the same task checks that the password and the hash never reach the events
([`src/basic-auth.test.ts`](../examples/local-and-secrets/src/basic-auth.test.ts)):

```ts
		const serialized = JSON.stringify(events);

		expect(serialized).not.toContain(Password);
		expect(serialized).not.toContain(Hash);
		expect(serialized).toContain('+admin:***');
```

Where secrets come from (environment variables, 1Password, your own source), masking and the ways they leak are
described in [secrets.md](secrets.md).

## Next

- [`examples/files-and-ensure`](../examples/files-and-ensure/README.md) and
  [`examples/local-and-secrets`](../examples/local-and-secrets/README.md) — the code of steps 3–7 with their runs.
- [The operations reference](../packages/taskop-operations/REFERENCE.md) — every built-in operation: `apt`, `systemd`,
  `docker`, `ufw`, `user`, …
- [The docs index](README.md) — how taskop works internally, in reading order.

## More examples

Each one is a small project in [`examples/`](../examples), with tests on a fake transport:

- [`examples/docker-compose-deploy`](../examples/docker-compose-deploy/README.md) deploys an app with docker compose:
  a registry login with a masked password, the compose files, the plan of what compose would recreate and why, `up`
  with a healthcheck, and the way back to the previous tag when a release is broken.
- [`examples/server-baseline`](../examples/server-baseline/README.md) sets up a new server: packages and a reboot when
  the upgrade needs one, a deploy user, hostname and time zone, ufw and sshd hardening, with the safeguards against
  locking yourself out explained step by step.
- [`examples/multi-host-flow`](../examples/multi-host-flow/README.md) works with several hosts: groups, vars per host,
  dependencies and a flow, choosing hosts in the CLI, preflight checks, and a rolling deploy one host at a time.
