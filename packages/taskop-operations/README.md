# taskop-operations

Built-in operations for [`taskop-core`](../taskop-core/README.md): idempotent actions on hosts (`file`, `apt`,
`systemd`, `sysctl`, `docker`, `ufw`, `timezone`, `hostname`, `user`), waiting (`wait`), read-only checks for health
tasks (`probe`), archives (`archive`) and secret sources (`createEnvSecrets`, `createOnePassword`). Tasks import them
from here and the primitives from the core:

```ts
import { defineTask } from 'taskop-core';
import { file, systemd } from 'taskop-operations';

export const sshdTask = defineTask({
	name: 'sshd',
	run: async (ctx) => {
		const result = await file(ctx).content({ path: '/etc/ssh/sshd_config', content: sshdConfig, mode: '0600' });

		if (result.changed) {
			await systemd(ctx).restart('ssh');
		}
	},
});
```

The package is built **only on the public API of the core** and the shell layer: proof that the public API is enough
for real operations, and a guarantee that the core works without this package. `taskop-core` and
[`taskop-shell`](../taskop-shell/README.md) are peer dependencies, so there is one copy of each per process (a
second core fails on load; `RawShell` is recognized by `instanceof`). taskop is pre-1.0: the API may change between
minor versions.

**You don't need to change this package to write your own operations.** `defineOperation` works the same in your
project, over primitives, your own commands and these operations, and the rules below (layout, codes, the generated
reference) don't apply there
([your own commands and operations](../../docs/overview.md#your-own-commands-and-operations)). The first part of this
README is for changing the package itself; the second lists what it provides.

Contents: [How it's built and how to extend it](#how-its-built-and-how-to-extend-it) ·
[What's included](#whats-included) · [the operations reference](./REFERENCE.md).

## How it's built and how to extend it

### The contract: `defineOperation` and methods

An operation is `defineOperation((ctx) => api)`: a function that takes a context and returns an object of methods.
The API is memoized per context (`file(ctx)` is the same object within a task), and a call with the context of a
finished task throws `ContextExpiredError`
([context-and-primitives.md](../../docs/context-and-primitives.md#operations)).

```ts
import { defineOperation } from 'taskop-core';

import type { HostnameApi } from './hostname.types.ts';
import { hostnameSet } from './set/set.method.ts';

/** Sets the host's hostname. */
export const hostname = defineOperation((ctx): HostnameApi => ({
	set: async (name) => hostnameSet(ctx, name),
}));
```

- The context type is `ChangeContext` by default (tasks and deferred actions); a read-only operation declares
  `HostContext` and works in preflight checks too (`probe`).
- A method that changes the host is a step — `ensure` with `check`/`apply`, or a changing command run by `invoke` — and
  returns a `StepResult` (`ok`, `changed`, `would-change`). Reads return data.
- An operation that is also an object (a secret source is a `PreflightCheck` with `.key()`) gets its properties as the
  second argument: `defineOperation(factory, { name, run, key })`.
- Operations depend on each other by plain calls (`apt` calls `file(ctx)`).

### Layout

A folder per operation, and in it a folder per method, however small: the methods of an operation are visible in the
file tree.

```
src/
  <operation>/
    index.ts                     the public API of the operation
    <operation>.operation.ts     the entry point: defineOperation assembles the API from the methods, no logic of its own
    <operation>.types.ts         the <Name>Api interface with JSDoc, types shared by several methods
    <operation>.utils.ts / .steps.ts / .errors.ts, <operation>-state.fake.ts   shared by several methods
    <method>/                    kebab-case of the method: content/, failed-units/, compose-plan/
      <method>.method.ts         the method
      <method>.types.ts / .utils.ts                       only its own
      <method>.test.ts, <method>.snapshot.test.ts, __snapshots__/
  shared/                        not an operation: the code maps and OperationError
  reference/                     the generator of REFERENCE.md (a test) and its helpers
  index.ts                       only `export * from './<operation>/index.ts'` and `'./shared/index.ts'`
```

| Kind | What it holds |
|---|---|
| `.operation.ts` | the operation's entry point: `defineOperation` and the calls of the methods |
| `.method.ts` | a method: its steps, everything that calls `ensure`/`invoke` |
| `.steps.ts` | steps shared by several methods that aren't methods themselves (`file.steps.ts`: read → change → write) |
| `.utils.ts` | pure functions: decisions, command args from options (`composeUpArgs`, `allowRuleArguments`), paths, hashes, diffs |
| `.errors.ts` | error classes users catch (`wait.errors.ts`: `WaitTimeoutError`) |
| `.types.ts` | exported types; local types of an implementation stay where they are used |
| `-state.fake.ts` | host answers shared by the tests of several methods (`file-state.fake.ts`); not built, may import `taskop-core/testing` |

- What one method needs lives in its folder; what several share, in the root of the operation. The method prefix stays
  in file names: `tree/tree.method.ts`, not `tree/method.ts`.
- A method folder has no `index.ts`: a sibling method imports the file directly (`../update/update.method.ts`); from
  outside, an operation is reached only through its `index.ts`.
- **Secret sources are the exception:** `createOnePassword` has two modes with different APIs, so its folders are the
  modes (`local/local.mode.ts`, `remote/remote.mode.ts`) without method folders; `createEnvSecrets` has none.
- The API type is `<Name>Api` (`FileApi`, `DockerApi`).

### Code rules

**Boundaries** (ESLint, checked on samples by `src/layer-boundaries.test.ts`):

- Imports: `taskop-core` and `taskop-shell` (the commands, their types, the parsers), in tests also their
  `/testing` entry points. No deep imports into the core (`taskop-core/src/…`), no `zx`, no UI libraries, no
  `console`, no `process.stdout`/`stderr`/`stdin`/`exit`: operations report through `log` and ask through `ask`.
- **Commands come only from the catalog of `taskop-shell`** and run through `invoke`. `rawShell`, `raw` and
  `joinCommands` are forbidden outside tests: a new command goes into the shell catalog with its fixture
  ([adding a command](../taskop-shell/README.md#adding-a-command)). Methods that hand the caller a whole `ExecResult`
  and its options (`docker(ctx).exec`, `docker(ctx).run`, `docker(ctx).composeConfig`, the remote 1Password `run`) run
  a catalog command through `remote`/`local`: `` remote(ctx, { ...options, name: command.name })`${command.build(args)}` ``.
- Another operation is imported only through its `index.ts` (`boundaries/dependencies`; tests may take other
  operations' fakes); cycles between operations are forbidden (`import-x/no-cycle`).
- When the core lacks something an operation needs, the core's public API grows; the boundary is not bypassed.
- No `if (ctx.mode.check)`: check mode is handled by `check`/`apply` of `ensure` and by `readOnly` of commands
  (`invoke` skips a changing command in check mode).

**Programs on the host.** The package can't know how users set up their hosts: nothing beyond the base system is
guaranteed. A third-party program (`curl`, `openssl`, `ss`) is declared in `programs` of its command, so `invoke` checks
it before the first run (`MissingProgramsError`), and the method's JSDoc says it is needed. Installing it is the
config's business, not the operation's.

**Errors and user-facing text.** The package writes no user-facing text
([user-facing text as codes](../../AGENTS.md#user-facing-text-as-codes)): the English words of its codes live in
`OperationsMessages` of [`taskop`](../taskop/README.md#messages).

- All codes are in [`src/shared/operations-codes.types.ts`](./src/shared/operations-codes.types.ts), shaped
  `operations.<operation>.<what>` (`<operation>` is the folder name): `OperationsErrorDetails` — errors and their
  `details`; `OperationsTextParams` — `log` messages, warnings, table labels, choice items. Both are exported
  (`OperationsCodes`) for the CLI's catalog.
- **A new error:** its code and `details` in `OperationsErrorDetails`, thrown as
  `throw new OperationError('operations.file.not-directory', { path })` with a literal code. Give an error its own class
  only when users need to tell it apart with `instanceof` (`WaitTimeoutError`); it extends `TaskopError` with the same
  code.
- **A new `log` message:** its code and params in `OperationsTextParams`, written with
  `` log(ctx).info({ code: 'operations.archive.size', params: { path, bytes } } satisfies OperationsText) ``. Without
  `satisfies` the literal is checked only as a `CodedText`, and a typo in a param passes. Strings from user code
  (`message` of `file(ctx).pick`) stay strings.
- Numbers and paths go as params, not formatted text: a size in `bytes`, formatted by the catalog. Lists are arrays
  (`names`, `paths`), nested texts are codes. Foreign text (stderr of a program, the message of a caught error) goes
  as it is into a `detail` param.
- No secret values in `details` or `params`: names of variables, `op://…` references and key numbers only (tests of
  `docker`, `user`, `one-password` check it).

**Tests** ([testing.md](../../docs/testing.md#scenarios-for-an-operation); for the rules of every package, see
[tests](../../AGENTS.md#tests)):

- A test sits next to what it tests: `<method>/<method>.test.ts`, or one `<operation>.test.ts` for a small operation.
  Commands and their parsing are tested in `taskop-shell`; here — what the operation does with the answers.
- A host state reused by several methods is a helper in `<operation>-state.fake.ts` (`file/file-state.fake.ts` derives the state that must match what is written).
- Tests call the operation on `createTestContext({ transport: createFakeTransport() })` and check events, statuses and
  invariants ("content through stdin", "no change — one command").
- What a method sends to the host is pinned by snapshots: `<method>/<method>.snapshot.test.ts` with `snapshotSteps`,
  one file per host state (`__snapshots__/<method>.<state>.snap.txt`: missing, matches, differs, check mode, …).
  Ordinary tests don't assert script text; the snapshot diff shows it. Snapshots show codes as they are
  (`operations.docker.local-not-running {}`): the core has no catalog.

### JSDoc and the reference

[REFERENCE.md](./REFERENCE.md) is generated from the code by `src/reference/reference.test.ts`: every operation with its
methods as calls from a task, the package's own types they take and give, and the error codes each method throws
(found by walking the code from the method). Never edit it by hand.

- The export of an operation and every member of its `*Api` interface have a `/** */` JSDoc (not `//`): what it does,
  what matters when using it, what it needs on the host. The test fails without it.
- An `@example` where the usage isn't obvious, at least one per operation, with generic names (`web1`, `deploy`,
  `app.example.com`), checked against the signatures. The test requires the JSDoc, not the examples; every example
  there is compiled as the body of an async function with the exports of this package and of the core,
  `readFileSync`, `ctx: ChangeContext` and the sample sources `secrets`, `hostSecrets` and `nginxConfig` in scope
  (`ExampleDeclarations` in `src/reference/operation-reference.test-utils.ts`): a wrong signature fails the test.
  `export` before a declaration in an example is dropped.
- An operation's API is the interface its call returns: an operation returning none fails the test. A method shows as
  a call from a task (`await apt(ctx).update(…)`) with the package's own types it takes, gives and throws expanded
  below (a type shown earlier in the operation is a link) and its errors.
- The errors of a method are the codes found by walking the AST from its implementation (the object literal member
  typed with the interface member) through the declarations of the package it reaches; a call of another operation's
  method follows that method only. Every error code must be reachable from a method or a helper as a literal
  (`new OperationError('<code>', …)` or `super('<code>', …)`), and a code `operations.<x>.*` needs a folder `<x>`.
- After a change: `pnpm vitest run src/reference -u` in the package (there is no separate script), then read the diff
  of REFERENCE.md.

### Adding an operation

1. Create `src/<operation>/` with `<operation>.types.ts`: the `<Name>Api` interface, a JSDoc on every method and an
   `@example` where the usage isn't obvious (at least one per operation).
2. Write each method in `<method>/<method>.method.ts` over `ensure`, `invoke` with catalog commands, and other
   operations; a missing command goes to `taskop-shell` first.
3. Assemble the API in `<operation>.operation.ts` with `defineOperation`, give the export a JSDoc, and export it from
   `index.ts` and `src/index.ts`.
4. Add the codes to `src/shared/operations-codes.types.ts`, their messages to `OperationsMessages` of `taskop`
   and samples to its `render-text.test.ts` ([the catalog rules](../taskop/README.md#messages)).
5. Write tests and snapshot scenarios next to the methods.
6. Regenerate REFERENCE.md, check the diff, add a line to [What's included](#whats-included); run `pnpm test:run` and
   `pnpm lint` in the package.

A new method of an existing operation follows the same steps inside its folder.

## What's included

Every method with its call, types, errors and examples is in [REFERENCE.md](./REFERENCE.md). Each operation takes a
task or deferred action context unless noted.

| Operation | What it is for |
|---|---|
| [`file`](./REFERENCE.md#file) | Files and directories: content, single lines, marked blocks, directories, removal, rsync, whole trees with a manifest, and picking a file or folder interactively (on the host or locally). Changes only what differs; shows diffs in diff mode (`mode.diff`). |
| [`apt`](./REFERENCE.md#apt) | Debian/Ubuntu packages: installing only what is missing, refreshing package lists when they are older than a given age, upgrades, third-party repositories in deb822. |
| [`systemd`](./REFERENCE.md#systemd) | Unit state, enabling, starting, masking and restarting units. |
| [`sysctl`](./REFERENCE.md#sysctl) | Kernel parameters as a file in `/etc/sysctl.d`, reloaded only on change. |
| [`probe`](./REFERENCE.md#probe) | Read-only checks for health tasks and preflight (any host context): ports, units, failed units, disk, uptime, load and memory, TLS certificate expiry. |
| [`archive`](./REFERENCE.md#archive) | A directory or file from the host into a local `tar.gz`, streamed, checked before it replaces the old one. |
| [`docker`](./REFERENCE.md#docker) | Docker Compose with a logged plan of what changes and why, restarts, `ps`, inspect, published ports, one-off containers, exec, registry login. |
| [`ufw`](./REFERENCE.md#ufw) | Firewall rules as declared state, default policies, enabling, and a drift report for health tasks. |
| [`timezone`](./REFERENCE.md#timezone) | Sets the time zone (`timedatectl`). |
| [`hostname`](./REFERENCE.md#hostname) | Sets the hostname (running and `/etc/hostname`). |
| [`user`](./REFERENCE.md#user) | A user with exactly the given groups, shell and `authorized_keys`. |
| [`wait`](./REFERENCE.md#wait) | Waiting for a port, an HTTP status or any condition, with a timeout and cancellation (`WaitTimeoutError`). |
| [`createEnvSecrets`](./REFERENCE.md#env-secrets) | Secrets from environment variables (any context); a preflight check that all of them are set. |
| [`createOnePassword`](./REFERENCE.md#one-password) | Secrets from 1Password through `op`: locally (any context; read on the client, masked, preloaded in one pass) or on the host (values never reach `taskop`). |

Next to them: `composeEnvFile` (an env file for compose), `renderTemplate` and `findTemplateReferences` (1Password
templates), `OperationError` and the code maps. Choosing and using a secret source is covered in
[secrets.md](../../docs/secrets.md).
