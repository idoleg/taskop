# taskop-shell

The shell layer of taskop: it builds shell commands and parses their output, but runs nothing. Running a command — the
transport, `become`, steps, events, masking, check mode — is the job of [`taskop-core`](../taskop-core/README.md).

- `rawShell`, `raw`, `joinCommands`, `scriptArgument` — commands from templates where every value stays one argument,
  and `toScript`, the script that runs them with the values passed as variables;
- parsing helpers (`parseJson`, `parseKeyValue`, `parseRows`, …) that check the format instead of returning a silent
  `undefined`;
- `defineCommand` and the catalog of over 90 commands the core and the built-in operations run with `invoke`;
- the error contract of all taskop packages (`TaskopError`, coded texts) in `taskop-shell/errors`;
- test helpers and real program output in `taskop-shell/testing` and [`fixtures/`](./fixtures/README.md).

```ts
import { invoke, remote } from 'taskop-core';
import { df, parseKeyValue, rawShell } from 'taskop-shell';

const space = await invoke(ctx, df, '/'); // → { totalBytes, usedBytes, availableBytes }

const { stdout } = await remote(ctx, { readOnly: true })`${rawShell`systemctl show -p ActiveState -- ${'docker'}`}`;
const activeState = parseKeyValue(stdout).get('ActiveState');
```

The core re-exports nothing from here: import `rawShell`, the parsers and the commands from this package. Its only
dependency is `typebox`; the core depends on it, never the other way around.

| Entry | What it gives |
|---|---|
| `taskop-shell` | Everything below: command building, parsers, `defineCommand`, the catalog, the error contract. |
| `taskop-shell/errors` | Only the error contract, without imports: the CLI and every package load it. |
| `taskop-shell/quote` | Only the quoting functions, without imports: what the CLI loads to print command lines. |
| `taskop-shell/testing` | `matches`, `fixture`, `readFixture`, `parseFixture` for tests. |

**You don't need to change this package to have your own commands.** `defineCommand` works the same anywhere in your
project, and the rules below (layout, codes, fixtures, the generated reference) don't apply there:
[your own commands and operations](../../docs/overview.md#your-own-commands-and-operations). The first part of this
README is for changing the package itself; the second lists what it has.

Contents: [How it's built and how to extend it](#how-its-built-and-how-to-extend-it) ·
[What's included](#whats-included) · [the command reference](./REFERENCE.md).

## How it's built and how to extend it

### Layout

```
src/
  shell/           rawShell, raw, joinCommands, scriptArgument, toScript, quoting, the check of where a value lands
  output/          parsers of command output, OutputFormatError, knownValue
  errors/          the entry /errors: TaskopError, CodedText, ShellErrorDetails — no imports
  commands/
    define-command.ts, command.types.ts, command.constants.ts, command.utils.ts   the contract
    catalog.ts     the list of every catalog command; the package tests go through it
    <program>/     the commands of one program: systemctl/, docker/, proc/, …; their types in <program>.types.ts
  reference/       the generator of REFERENCE.md (a test) and its helpers
  testing.ts       the entry /testing
fixtures/          real output of the commands, found by the command's name: systemctlShow → systemctl/show…
scripts/           shell-gate.ts: the templates of the shell tests in other shells in Docker (`pnpm test:shells`)
```

### The contract: `defineCommand`

A command is one program call described as data: how to build it, how to read its answer, what it needs on the host.
`defineCommand` only describes it; `invoke` of the core builds, runs and parses it
([execution-and-transports.md](../../docs/execution-and-transports.md#definecommand)).

```ts
import { defineCommand, parseKeyValue, rawShell } from 'taskop-shell';

/** The `ActiveState` of a systemd unit. */
export const unitActiveState = defineCommand({
	name: 'systemctl show',
	readOnly: true,
	build: (unit: string) => rawShell`systemctl show -p ActiveState -- ${unit}`,
	parse: ({ stdout }) => parseKeyValue(stdout).get('ActiveState'),
});
```

The type of the args comes from `build`, the type of the result from `parse`; without `parse` the result is the
`CommandOutput` (`stdout`, `stderr`, `exitCode`).

| Field | Meaning |
|---|---|
| `name` | Shown in errors, logs and the console instead of the script. |
| `readOnly` | `true`: runs in check mode and preflight and gives its result; `false`: check mode skips it, `invoke` gives an `InvokeOutcome` (`{ executed, result }`). |
| `build` | Args → `RawShell`. |
| `parse` | Output and args → the result. Not called when the command didn't run. |
| `programs` | Third-party programs it needs beyond the base system, checked before the first run: `MissingProgramsError`. |
| `exitCodes` | Codes that are an answer, not a failure (`grep` exits with 1 for "not found"). `[0]` by default. |
| `quiet` | Hide the output of a successful run in the console; the `invoke` option wins. |
| `secretStdout` | stdout goes only to the result: never into events, the log or errors. |
| `signature` | The first words of the script, for `matches`. `name` by default; set it when the script starts differently. |

Rules for what a command is:

- **One program, no consumer.** A catalog command calls one program or one system interface and knows nothing of who
  calls it and why. Combining answers is the consumer's job: host facts are gathered by `facts(ctx)` of the core from
  `osRelease`, `uname`, `ipAddresses` and other commands, not by a facts script here. taskop's own conventions stay in
  the core too: where `reboot(ctx).require` keeps its reasons is known there and read through `readFile`.
- **An optional program is an answer.** When a program may be missing (`docker`, `ip`, `timedatectl`, `dpkg`), bash's
  exit code 127 — `ProgramNotFound` — goes into `exitCodes` and `parse` gives `null`. Codes a program uses as answers
  are handled the same way (`systemd-detect-virt` prints `none` with code 1, `getent` exits with 2 for no user). A
  program without which the command makes no sense (`ss`, `openssl`) goes into `programs` instead.

  ```ts
  export const nproc = defineCommand({
  	name: 'nproc',
  	readOnly: true,
  	exitCodes: [0, ProgramNotFound],
  	build: () => rawShell`nproc`,
  	parse: ({ stdout, exitCode }) => (exitCode === ProgramNotFound ? null : Number(stdout.trim())),
  });
  ```

- **Known states are unions.** A state a program prints is a union of literals, not `string`: `UnitActiveState`,
  `UnitFileState`, `ContainerStatus`, `ContainerHealth`. `knownValue(value, known)` turns a value a newer program added
  into `'unknown'` (no crash, no false match); no value at all is `'none'` (a unit without a unit file, a container
  without a healthcheck). Text meant for people (`subState`, the `status` of `docker ps`) stays a string.
- **Only the base system.** No `jq`, `python` or other programs "for convenience" (`src/no-third-party-programs.test.ts`
  checks every catalog command); structured output where the program has it (`--format`, `--output`, `-p`).
- **`--` before paths**: a path that starts with `-` would become an option, and quoting doesn't help.

### Code rules

- **Imports:** only `typebox` and Node built-ins, without `node:child_process`. No other `taskop*` package (the core
  depends on this package), no `zx`, no UI libraries, no `console`: ESLint, checked on samples by
  `src/layer-boundaries.test.ts`. Tests may run a real shell.
- Everything is pure: importing the package runs nothing.
- `src/shell/shell-quote.ts` (the entry `/quote`) and `src/errors/` (the entry `/errors`) import nothing outside
  themselves.
- **No text for people** ([texts as codes](../../AGENTS.md#texts-as-codes)). An error is a `TaskopError` with a code
  from `ShellErrorDetails` ([`src/errors/shell-errors.types.ts`](./src/errors/shell-errors.types.ts)),
  `shell.<area>.<what>` in kebab-case; its English text is in `ShellMessages` of
  [`taskop`](../taskop/README.md#messages). A thrown error class is kept only where user code tells it apart
  (`OutputFormatError`, `UnsafeInterpolationError`, `ShellArgumentError`).
- **Details never quote output**, which may hold secrets: only field names, schema paths, counts and line numbers —
  not even the text of a `SyntaxError`.
- Secrets are unknown here except for the `NotAnArgument` brand; checking a script for secrets is the core's job.

### Tests and fixtures

- Parsing is tested on real output from [`fixtures/`](./fixtures/README.md), not on strings typed into a test. Every
  catalog command has at least one fixture, found by its export name in kebab-case (`systemctlShow` →
  `systemctl/show.*` or `systemctl/show/*`, `dockerComposeUp` → `docker-compose/up*`, `pathExists` → `path/exists.*`),
  so a command is named `<program><Subcommand>`: `src/fixtures.test.ts` fails without a fixture. The only exception is
  `tarArchive`, whose output is a binary archive.
- A command that changes the host is captured too: its output is what the console shows, stderr included when the
  program writes there (`apt-get`, `systemctl enable`).
- A fixture has a header (`command`, `date`, `os`, optional `description`, `exit`, `stream`) and then the output byte
  for byte; it is anonymized and tied to the system and program version, not to a machine. Output no container or real
  host can give is generated from the program's documentation and says so in `description`. Format, naming and
  anonymizing: [`fixtures/README.md`](./fixtures/README.md).
- The rules for every package's tests: [tests](../../AGENTS.md#tests).

### JSDoc and the reference

[REFERENCE.md](./REFERENCE.md) is generated from the code by `src/reference/reference.test.ts`: every catalog command
with its JSDoc, the `invoke` call with its own types, what runs on the host, its errors, and what `parse` gives on its
first fixture. Never edit it by hand.

- Every exported command has a JSDoc right before `defineCommand`, with no helper in between: the test fails without
  it. One or two lines: what it gives, what `null` means.
- The example of a command is its first fixture by name; a more telling fixture or the args `parse` needs go into
  `ReferenceExamples` of the test. The exit code and the stream of the output come from the fixture header: optional
  `exit:` (`0` by default) and `stream:` (`stdout` by default, `stderr`, or `both` — stdout and stderr together).
- When `build` can run (no args, or args set in `ReferenceExamples`), its text must match the `command` of the fixture
  header, whitespace aside: the test fails on drift.
- A command shows as an `invoke` call (args from `ReferenceExamples`, else the name of `build`'s parameter, `args` when
  destructured) with its own types expanded below; its script in full when it has up to 3 lines of up to 100
  characters, otherwise its programs and a link to the source file.
- Its errors are the `ShellErrorDetails` codes found by walking the AST of its `defineCommand` and the declarations of
  the package it reaches (`new X('code', …)` / `super('code', …)`, the code a literal), `src/shell` aside (its codes
  are told once in the intro), and the exit codes outside `exitCodes`. Every code must be thrown by some command or be
  `shell.value.*` / `shell.interpolation.*`, or the test fails.
- After changing a command: `pnpm vitest run src/reference -u` in the package (there is no separate script), then read
  the diff of REFERENCE.md.

### Adding a command

1. Put it in `src/commands/<program>/<command>.ts` (a new folder gets an `index.ts`, and `src/commands/index.ts`
   re-exports it); its result types go to `<program>.types.ts`. Name the export `<program><Subcommand>`
   (`systemctlShow`): its fixtures are found by that name.
2. Write it with `defineCommand`: `rawShell` in `build`, a parser from `src/output` in `parse`, `programs` and
   `exitCodes` by the rules above, a JSDoc right above.
3. A new failure is a code in `ShellErrorDetails` plus its message in `ShellMessages` of `taskop` and a sample in
   its `render-text.test.ts` ([the catalog rules](../taskop/README.md#messages)).
4. Add the command to `src/commands/catalog.ts` and to `samples` in `src/no-third-party-programs.test.ts`.
5. Capture its output on a real host into the fixture its name gives — `systemctlShow` →
   `fixtures/systemctl/show.<case>.txt` or `fixtures/systemctl/show/<case>.txt` — with a header; for a non-zero exit or
   stderr output set `exit:` / `stream:`.
6. Test `parse` on the fixtures and `build` on tricky args (spaces, quotes, empty lists) next to the code.
7. Regenerate REFERENCE.md (`pnpm vitest run src/reference -u`) and check the diff; run `pnpm test:run` and
   `pnpm lint` in the package.

## What's included

### Building commands: `rawShell`

**The template text is code; everything in `${}` is data** and stays exactly one argument — never code, never an
expansion. `raw()` is the only way to put code in through `${}`. The text shows a value quoted, a safe value bare, so
commands read well in logs. The result is a `RawShell`: pass it to `remote`, `local`, or into another command.

```ts
rawShell`rm -f ${'/srv/my app/old.log'}`; // rm -f '/srv/my app/old.log'
rawShell`rm -f ${'a; rm -rf /'}`; // rm -f 'a; rm -rf /' — one odd path, not a second command
rawShell`ufw allow ${2222}/tcp`; // ufw allow 2222/tcp
rawShell`apt-get install -y ${['nginx', 'curl']}`; // an array is several arguments, an empty one is nothing
rawShell`docker compose up -d ${force ? ['--force-recreate'] : []} ${service}`; // optional flags
rawShell`echo "$HOME"`; // shell variables go into the text; rawShell`echo ${'$HOME'}` prints the text $HOME
```

A `RawShell` keeps code and values apart (`parts`). `text` shows it with every value quoted, for logs and errors;
what runs is `toScript(shell)`: a prologue line that assigns each value to a variable, then the code referring to
them, so no value is ever parsed as code. Never run `text`: pass the `RawShell` to `remote`/`local`, or `toScript` of
it to a shell. The names `__tq<N>` of the prologue are reserved.

```ts
toScript(rawShell`cp ${'a b'} ${'/srv/app'}`);
// __tq1='a b'; __tq2=/srv/app
// cp ${__tq1+"$__tq1"} ${__tq2+"$__tq2"}
toScript(rawShell`uptime`); // uptime — without values it is the text itself
```

A `RawShell` inside another is spread into it: its code stays code, its values stay values, so nesting never quotes
twice. The outer template checks each of its values where it lands; its `unescaped` mark carries over too. The
constructor runs the same check, so a `RawShell` built by hand from parts is checked like a template (pre-1.0: it takes
parts now, not a text). An array may mix strings and ready commands. `joinCommands([…])` joins ready commands with
`&&` and checks the joined code once; a command that ends with a heredoc needs a newline after its delimiter line, or
the `&&` lands on it and the joined command is rejected. `scriptArgument(inner)` passes a whole command as one
argument of `sh -c`, `su -c` and the like: that shell gets `toScript(inner)` with its own prologue, never
`inner.text`:

```ts
const countErrors = rawShell`grep -c ${'error: disk'} ${'/var/log/app.log'}`;

rawShell`errors="$(${countErrors} || true)"`; // errors="$(grep -c 'error: disk' /var/log/app.log || true)"
joinCommands([rawShell`mkdir -p ${'/srv/my app'}`, rawShell`chown deploy ${'/srv/my app'}`]);
// mkdir -p '/srv/my app' && chown deploy '/srv/my app'
rawShell`su deploy -c ${scriptArgument(countErrors)}`;
// su deploy -c 'grep -c '\''error: disk'\'' /var/log/app.log'
```

**What fails, and when.** Every check runs while the command is built, so a unit test of a `build` function catches
it: a value that can't be an argument (`undefined`, an object, `NaN`, a string with NUL) throws `ShellArgumentError`
(`shell.value.*`); a value where a reference to it wouldn't stay one exact word — inside single quotes, a comment,
backticks, arithmetic or `${…}` of the template, glued to `\`, `$` or `~` — throws `UnsafeInterpolationError`
(`shell.interpolation.*`), whatever the value is. Plain code, double quotes and the body of an unquoted heredoc are
fine. The lexer that finds where a value lands models only what bash and dash read alike and fails closed: after the
first construct it doesn't model exactly, every later value is rejected (`shell.interpolation.unknown`), never assumed
safe. Multi-line commands with `\` after a space work.

```ts
rawShell`echo "hello ${name}"`; // fine: a value in double quotes stays exactly the value
rawShell`cat > /etc/motd <<EOF\nWelcome to ${name}\nEOF`; // fine: a line EOF in the value doesn't end the body
rawShell`echo 'hello ${name}'`; // UnsafeInterpolationError: shell.interpolation.single-quotes, { position: 1 }
rawShell`echo $(( ${count} + 1 ))`; // UnsafeInterpolationError: shell.interpolation.arithmetic — pass a number
rawShell`echo $${'HOME'}`; // UnsafeInterpolationError: shell.interpolation.dollar — write rawShell`echo "$HOME"`
```

The full picture is in [shell-safety.md](../../docs/shell-safety.md): what runs and how values are quoted, which are
accepted, every rejected position with its code,
[templates that pass and don't](../../docs/shell-safety.md#passes--doesnt-pass),
[why `raw()` exists](../../docs/shell-safety.md#why-raw-exists) and what to reach for first, the secret check, and
[what this doesn't protect against](../../docs/shell-safety.md#known-gaps-what-to-avoid-in-templates).

**Read the [known gaps](../../docs/shell-safety.md#known-gaps-what-to-avoid-in-templates) before writing templates.**
Quoting keeps a value from becoming code, but bash still evaluates a value put into arithmetic, a subscript or a
variable name, and `eval`, `trap`, `sh -c` or `ssh` run their arguments as code; some of these forms are caught only
best-effort, others not at all. Keep values plain arguments and compute numbers in TypeScript.

### Parsing output

The parsers read the `stdout` of a finished command and check its format: when a host prints something else, the
result is an `OutputFormatError` with a `shell.output.*` code, not a silent `undefined`.

| Output | Parser |
|---|---|
| JSON, JSON Lines | `parseJson(stdout, schema, { lines? })` — checked by a TypeBox schema, typed by it |
| `key=value`, `/etc/os-release`, `systemctl show` | `parseKeyValue(stdout, { separator? })` → `Map`; first separator, quotes removed, `#` comments skipped |
| the same, blocks separated by a blank line | `parseKeyValueBlocks` |
| the same, keys repeat on purpose | `parseKeyValueEntries` → `[key, value][]` in order |
| a table: tabs (default), `'whitespace'`, `'\0'` records | `parseRows(stdout, columns, { separator?, skipHeader? })` — the last column takes the rest of the line |
| plain lines | `outputLines` — non-empty lines, `\r\n` aware |
| a state from a known set | `knownValue(value, known)` → the value or `'unknown'` |

```ts
// docker ps --format '{{.Names}}\t{{.State}}\t{{.Status}}'
parseRows('api\trunning\tUp 2 hours\n', ['name', 'state', 'status']);
// [{ name: 'api', state: 'running', status: 'Up 2 hours' }]

// docker compose ps --format json — one object per line
parseJson(stdout, Type.Object({ Service: Type.String(), State: Type.String() }), { lines: true });
```

Values from `parseKeyValue` and `parseRows` are strings: the caller converts numbers and dates. With `'whitespace'` an
empty field can't be told from a missing one, so prefer a tab-separated format where fields may be empty, and `'\0'`
for file names, which may hold anything. Don't catch `OutputFormatError` unless another format is a normal answer: it
means a broken assumption, and the task should fail.

### Errors: `taskop-shell/errors`

The contract every taskop package uses: `TaskopError<Code, Details>` (`message` is the code, `details` the data,
`cause` the original error), `CodedText`/`TaskopText` (what `log`, `ask` and error lists take), `TextParam`,
`isTaskopError`, `isCodedText`, `errorText`, and `ShellErrorDetails`, the map of this package's codes. How texts flow
from codes to words: [events-and-reporting.md](../../docs/events-and-reporting.md#the-text-contract).

### Testing helpers: `taskop-shell/testing`

`matches(command, args?)` makes a fake-transport rule for a command (any call, or exactly this one); `fixture(name)`
gives the output of `fixtures/<name>.txt`, `readFixture(name)` the header too, `parseFixture(text)` reads a fixture of
your own in the same format.

```ts
import { createFakeTransport } from 'taskop-core/testing';
import { systemctlShow } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';

const transport = createFakeTransport().on(matches(systemctlShow), { stdout: fixture('systemctl/show/masked') });
```

`matches` looks for the command's `signature` at the start of any line of the script, so a change of flags doesn't
break other tests, and `systemctl show` doesn't match `systemctl show-environment`. Commands that start alike
(`docker compose` scripts all begin with `cd <project> && docker compose <files>`; `systemctl` and `systemctl show`)
are told apart only by `matches(command, args)`, put before the general rule. How to test with them:
[testing.md](../../docs/testing.md).

### The command catalog

Every command with its call, types, errors and a real example: [REFERENCE.md](./REFERENCE.md). By purpose:

| Group | Commands | For |
|---|---|---|
| Host facts | [os-release](./REFERENCE.md#os-release), [uname](./REFERENCE.md#uname), [dpkg](./REFERENCE.md#dpkg), [invoking-user](./REFERENCE.md#invoking-user), [nproc](./REFERENCE.md#nproc), [proc](./REFERENCE.md#proc), [systemd-detect-virt](./REFERENCE.md#systemd-detect-virt), [findmnt](./REFERENCE.md#findmnt), [ip](./REFERENCE.md#ip) | What the host is; what `facts(ctx)` is built from. |
| Programs | [missing-programs](./REFERENCE.md#missing-programs) | Which programs are not in `PATH`; behind `programs(ctx)` and `invoke`'s check. |
| Reboot | [reboot](./REFERENCE.md#reboot), [needrestart](./REFERENCE.md#needrestart), [read-file](./REFERENCE.md#read-file) | Whether a reboot is required and why, marking and running it; behind `reboot(ctx)`. |
| Files | [file](./REFERENCE.md#file), [find](./REFERENCE.md#find) | State, hashes, atomic writes, copies and moves of files and directories, directory listings. |
| Packages | [apt](./REFERENCE.md#apt), [curl](./REFERENCE.md#curl) | Installed packages, update age, `apt-get` without questions, downloads. |
| systemd | [systemctl](./REFERENCE.md#systemctl) | Unit states, failed units, `enable`/`start`/`mask`/… in one command. |
| Docker | [docker](./REFERENCE.md#docker), [docker-compose](./REFERENCE.md#docker-compose) | The daemon, containers, `docker run`, registry login; compose `up`, dry-run plans, config hashes, exec. |
| Firewall | [ufw](./REFERENCE.md#ufw) | Added rules, defaults, status, and changing them. |
| System settings | [timedatectl](./REFERENCE.md#timedatectl), [hostname](./REFERENCE.md#hostname), [sysctl](./REFERENCE.md#sysctl), [user](./REFERENCE.md#user) | Time zone and NTP, hostname, kernel parameters, user accounts. |
| Health | [df](./REFERENCE.md#df), [ss](./REFERENCE.md#ss), [openssl](./REFERENCE.md#openssl), [network](./REFERENCE.md#network) | Disk space, listening ports, certificate expiry, whether a port accepts connections. |
| Archives | [archive](./REFERENCE.md#archive) | Size, content hash, `tar.gz` to stdout, archive check. |
| 1Password | [op](./REFERENCE.md#op) | `op` sign-in checks, missing references, `inject`, `run`, `read` — for the 1Password secret source. |
