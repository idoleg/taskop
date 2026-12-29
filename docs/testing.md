# Testing

Tasks, operations and the core itself are tested without servers: the ports (transport, runtime, `Interaction`,
clock) have fakes, and a test checks what code **would do** to a host — its commands, steps, questions and events.
Tests use vitest; `test:run` is `vitest run --typecheck`, so type tests (`expectTypeOf`, `@ts-expect-error`) run with
the rest.

## What to test

Test **your decisions**, not taskop's:

- the branches of a task or an operation: what it does on a host where the thing is missing, already right, different,
  broken;
- idempotency: on a host already in the target state nothing is `changed`;
- check mode: no changing command runs, nothing is asked (`mode: { check: true }`);
- secrets: never in a command line, in events or in a snapshot; passed through stdin or `env` where you meant it;
- questions: what is asked, in which order, and what happens when nobody can answer: `interaction: nonInteractive()`
  (from `taskop-core`) makes a question fail with `InteractionRequiredError` and its hint, as a run without a
  terminal does; `scriptedInteraction([], { isInteractive: false })` only fits code that checks `isInteractive` and
  asks nothing (a question to it throws a plain `Error`);
- your own commands: `parse` on real output, `build` on tricky arguments (spaces, quotes, empty lists);
- your config: it validates, vars fit their schemas, selectors select what you expect.

**Don't test** what already has its own tests:

- built-in operations and commands from the inside — the exact scripts `file(ctx).content` or `apt(ctx).packages` run,
  or the parsing of `systemctl show`. Assert on your call and its result, or snapshot your task as a whole and let the
  snapshot change when a built-in one changes;
- the core: task order, masking, the question queue, how ssh is called;
- real servers in unit tests: a test with sshd is slow and depends on the machine; the fake transport and the tests of
  the ssh argument builder cover what taskop sends.

## Which tool

| What | Tool |
|---|---|
| A pure helper (rendering a config file, computing a value) | a plain unit test |
| Your own command: parsing, building | `command.parse(output, args)` on a fixture, `command.build(args).text` |
| A task or an operation: what it runs, asks and reports | `runTestTask` / `createTestContext` with a fake transport; assert on `transport.texts()`, `events`, `interaction.requests` |
| What code does to a host, as a whole, in several host states | `snapshotSteps` + `toMatchFileSnapshot` |
| A preflight check | `runTestCheck` |
| The config | `validateConfig(config)`, `validateConfigVars(config)`, `createPlan(validated, selection)` |

## Test entry points

- **`taskop-core/testing`** ([`src/testing.ts`](../packages/taskop-core/src/testing.ts)) — core fakes:
  - `createFakeTransport()` — answers commands by rules: `.on(matcher, response)` where a matcher is a substring, a
    `RegExp` or a function that takes the command text, and a response is `{ stdout, stderr, exitCode, stopReason }` (or a
    function that takes the text); the **first** matching rule wins, in the order of `.on` calls; commands without a rule
    succeed with empty output; `calls`, `texts()`, `isClosed()` show what ran. As in a `TransportCommand`, a call's
    `text` is the command for people, values quoted, as the log shows it, and what rules and `texts()` see; its
    `script` is what a real transport would run, `toScript` of the command ([shell-safety.md](shell-safety.md#what-runs));
    `setSyncChanges`, `setKeptConnections` fake rsync and kept connections
    ([`services/transport/transport.fake.ts`](../packages/taskop-core/src/services/transport/transport.fake.ts));
  - `createFakeRuntime({ remote, local, runProcess })` — a runtime for `startRun`/`createTaskop` without ssh or local
    processes; `createLocalTransport` — the real local one;
  - `createTestContext(options)` — a context of any kind over fake services: `{ ctx, events, mask,
    deferredRequests, createContext, expire }`; options set the transport(s), mode, host, connection, vars,
    interaction, clock, signal ([`runner/testing/context.fake.ts`](../packages/taskop-core/src/runner/testing/context.fake.ts));
  - `runTestTask(task, options)` / `runTestCheck(check, options)` — call a task or a check with its declared vars
    checked against its schemas, as the runner would; reject with the task's error. Only the vars are prepared like a
    run: `runTestTask` doesn't ask the dangerous-task confirmation or the `step` question, doesn't run deferred actions
    (read the requests with `deferredRequests()`) and doesn't expire the context (call `expire()` to test work left
    behind); `runTestCheck` calls only the check's `host`, never its `run`;
  - `snapshotSteps(run, options)` — see [below](#step-snapshots);
  - `scriptedInteraction(answers, { isInteractive })` — answers `[{ kind: 'confirm', answer: true }, …]` in order and
    records `requests`; a question without an answer, or of another kind, throws a plain `Error` (for the
    non-interactive case use the core's `nonInteractive()`);
  - `createFakeClock()`, `TestRunMode`;
  - `answerFacts(transport, answers?)`, `answerRebootStatus(transport, answer?)` — add rules to a fake transport so it
    answers `facts(ctx)` and `rebootStatus(ctx)` for a described host.
- **`taskop-shell/testing`** — `matches(command, args?)` (a matcher for a command, by its signature or by its exact
  text for `args`), `fixture(name)` and `readFixture(name)` (the package's fixtures), `parseFixture(text)` (a fixture
  file of your own in the same format).

The fakes are exported only through these entry points; production code can't import a `*.fake.ts` (an ESLint rule), and
the fakes follow the core layers ([overview.md](overview.md#core-layers)).

## Testing a task

```ts
import { createFakeTransport, runTestTask, scriptedInteraction } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { invokingUser } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';

// sudoCheck is the task's own command (`sudo -n true`), invokingUser a built-in one
import { sudoCheck, sudoTask } from './sudo.ts';

const sudoWithPasswordHost = (): FakeTransport =>
	createFakeTransport()
		.on(matches(sudoCheck), { exitCode: 1, stderr: 'sudo: a password is required' })
		.on(matches(invokingUser), { stdout: fixture('invoking-user/deploy') });

it('asks the password once and passes it through stdin, never in the command or the events', async () => {
	const transport = sudoWithPasswordHost();
	const interaction = scriptedInteraction([{ kind: 'password', answer: 'deploy-password' }]);
	const { events } = await runTestTask(sudoTask, { transport, interaction, hostName: 'web1' });

	expect(transport.calls.at(-1)).toMatchObject({ kind: 'exec', input: 'deploy-password\n' });
	expect(JSON.stringify(events)).not.toContain('deploy-password');
});

it('check mode asks nothing', async () => {
	const interaction = scriptedInteraction([]);

	await runTestTask(sudoTask, { transport: sudoWithPasswordHost(), interaction, mode: { check: true } });

	expect(interaction.requests).toEqual([]);
});
```

## Describing a host

A fake transport is a host in a known state. Describe the state, not the commands:

- one helper per state, named after it — `updatedHost('two-hours')`, `hostWithFile(content)` — shared by the tests of
  everything that looks at that state;
- match commands with `matches(command)` rather than a substring of the text, so a change in quoting or flags doesn't
  break the rule;
- answer with real output from a [fixture](#fixtures), not a string typed into the test;
- `answerFacts` and `answerRebootStatus` for facts and reboot status, instead of rules for each of their commands.

```ts
export const updatedHost = (age: UpdateAge): FakeTransport =>
	createFakeTransport().on(matches(aptUpdateAge), { stdout: fixture(`apt/update-age.${age}`) });
```

The first matching rule wins, so a `.on()` added to a helper's transport later can't override the helper's own rule
for the same command. A test that needs a variation either passes it to the helper
(`hostWithFile(content, { mode: '0644' })`, the helper picks the response) or starts from its own
`createFakeTransport()`, adds its specific rules first and then the shared ones (`answerFacts(transport)` after them).

A command without a rule **succeeds with empty output**. That keeps tests short, but a forgotten rule makes code see an
empty, successful answer, so check what ran. For code that calls built-in operations or commands, don't assert the exact
list of `transport.texts()` — it changes with every change inside them; check what matters with a predicate
(`expect(transport.texts().some(matches(aptGetInstall))).toBe(true)`) or take a [step snapshot](#step-snapshots).
An exact list is fine for code that runs only your own commands.

## Step snapshots

`snapshotSteps(run, options)` ([`runner/testing/snapshot-steps.fake.ts`](../packages/taskop-core/src/runner/testing/snapshot-steps.fake.ts))
runs code on a test context and writes down, as text, what it would do to the host: steps with statuses, commands with
their stdin, rsync, questions, warnings, deferred actions and the result. A failure is part of the snapshot, not a
rejected promise; secrets are masked, temporary names, backup times and `rootDirectory` normalized. It returns
`{ text, changedSteps }`.

```ts
it.each<UpdateAge>(['fresh', 'two-hours', 'missing-stamp'])('%s', async (age) => {
	const snapshot = await snapshotSteps(async (ctx) => apt(ctx).update(), { transport: updatedHost(age) });

	await expect(snapshot.text).toMatchFileSnapshot(`__snapshots__/update.${age}.snap.txt`);
});
```

```
# test-host: test-host:22, become: no

▸ apt update
  $ apt update age: stamp=$(stat -c %Y /var/lib/apt/periodic/update-success-stamp 2>/dev/null || echo 0); echo $(( $(date +%s) - stamp ))  [read]
    → ok
  $ apt-get update: apt-get -o DPkg::Lock::Timeout=300 update && …
    → changed
  = changed
```

A changed snapshot shows in review exactly what a code change does to a server. Update snapshots with `vitest -u`
and read the diff before committing it.

## Scenarios for an operation

An operation (built-in or your own) gets one snapshot per host state that changes what it does, in a
`*.snapshot.test.ts` next to the method, files in `__snapshots__/<method>.<state>.snap.txt`. The usual matrix — e.g.
`file(ctx).content` has `missing`, `matches`, `differs`, `mode-differs`, `invalid`, `binary`, `check`:

| Scenario | What it shows |
|---|---|
| missing | the thing is created; status `changed` |
| matches | only read-only checks run; status `ok` — idempotency |
| differs (each attribute that can differ) | only what differs is changed |
| invalid / a command fails | the error, its code and what was left on the host |
| check mode (`mode: { check: true }`) | read-only commands only; `would-change` |
| diff mode, for steps that support it | the diff attached to the step |
| no answer (`interaction: nonInteractive()`), for operations that ask | `InteractionRequiredError` with the hint, nothing changed |

Plain unit tests next to it cover what a snapshot doesn't say well: thrown error codes and details
(`toMatchObject({ code, details })`), argument validation, return values.

## Fixtures

Real output of commands lives in [`taskop-shell/fixtures/`](../packages/taskop-shell/fixtures), grouped by program. Each
file has a header (`command`, `date`, `os`, optional `description`, `exit`, `stream`) and then the output byte for byte —
parsers are tested on exact whitespace. A response reused by several tests is a fixture, not a string in a test.

- **Built-in fixtures.** `fixture('systemctl/show/masked')` gives the output of a built-in command in a known state; use
  them to describe hosts for your own tasks too — the same output the built-in parser is tested on.
- **Your own.** For your own commands keep fixtures in your project in the same format and read them with
  `parseFixture(readFileSync(path, 'utf8'))`.
- **Capturing.** Run the command on a real host and save its output untouched; replace names, addresses and keys with
  generic ones (`web1`, `203.0.113.10`, `2001:db8::10`). The format, naming and the anonymizing rules are in the
  [fixtures README](../packages/taskop-shell/fixtures/README.md).

## Good and bad practices

| Do | Don't |
|---|---|
| Describe a host state with one named helper and reuse it | Copy the same `.on(…)` rules into every test |
| Match with `matches(command)` | Match on a long substring of the text, which breaks on any change in quoting |
| Answer with fixtures of real output | Type output into the test by hand; parsers then pass on output no host prints |
| Assert on outcomes: statuses, events, questions, `transport.texts().some(matches(command))` | Assert on private helpers or internal call order, or on the exact `transport.texts()` of code that calls built-in operations |
| Snapshot what reaches the host, one file per state | One giant snapshot of everything, or a snapshot nobody reads in review |
| Check that secrets are absent: `expect(JSON.stringify(events)).not.toContain(secret)` | Assume masking covers values you never passed through `maskSecret` ([secrets.md](secrets.md#how-secrets-leak)) |
| Test check mode and the non-interactive case of code that changes or asks | Test only the happy path in a terminal |
| Assert error codes and details: `toMatchObject({ code, details })` | Assert rendered English messages: they belong to the CLI catalogs |
| Assert an unset field with `toBeUndefined()` or `expect.not.objectContaining({ title: expect.anything() })` | `not.toHaveProperty('title')`: event payloads and results list every field, an unset one as `undefined` (only the location fields of events, `hostName`, `taskId`, `actionName`, stay absent) |
| Keep tests deterministic: `createFakeClock()`, fixed vars | Depend on the real time, the network or a real server in a unit test |

## Inside the packages

- **Generated references.** The shell and operations `REFERENCE.md` files are generated from the code by
  `src/reference/reference.test.ts` in each package: signatures, JSDoc and error codes. Operations' `@example`s are
  type-checked; a shell command's example is its first fixture (or args from `ReferenceExamples`), and the text `build`
  produces is checked against the fixture's `command:` header. The test fails while a reference is stale; `vitest -u`
  rewrites it. Edit the JSDoc, never the file.
- **Structure tests.** `layer-boundaries.test.ts` in each package checks the import rules on purpose-built violations;
  `public-api-imports.test.ts` (core) checks that `/client` doesn't reach the runner, transports or loaders, and
  `core-copy*.test.ts` the second-copy guard.
- **Real processes.** Tests that need a real Node process spawn one: config loading (`load-config.node.test.ts`),
  abandoned rejections under every `--unhandled-rejections` mode (`abandoned-rejections-process.test.ts`), real
  processes (`run-process.test.ts`), the CLI's `main` (`taskop/src/cli/main.test.ts`).
- **Lint of tests.** `pnpm lint` checks tests with `@vitest/eslint-plugin`: no `.only` or `.skip`, no commented-out
  tests, `it` rather than `test`, no `expect` outside a test or under a condition, and every test asserts something.
  A type-only test asserts with `expectTypeOf`/`assertType`; `@ts-expect-error` is not an assertion, so a test of what
  doesn't compile also asserts what the case that compiles does. A declared identifier starting with `test` or ending
  with `Test` is an error (`id-match`). `no-unsafe-assignment`/`no-unsafe-argument` are off in tests (not in their
  helpers): `expect.objectContaining()` and the other asymmetric matchers are typed `any`.
