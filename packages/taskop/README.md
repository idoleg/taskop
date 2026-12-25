# taskop

The `taskop` command: runs tasks from `taskop.config.ts` on hosts over SSH, shows the run in the terminal and writes a
log of it. It is one frontend over [`taskop-core`](../taskop-core/README.md) and talks to it only through
`taskop-core/client`.

How taskop works internally, across all four packages, is described in [the architecture docs](../../docs/README.md).
The CLI in detail — every command and option, the terminal, the run log, what the console shows, exit codes — is in
[docs/cli.md](../../docs/cli.md).

taskop is pre-1.0: the API may change between minor versions.

## Using it

### Install

```bash
npm install taskop taskop-core taskop-operations taskop-shell
```

Run it with `npx taskop`, through direnv or an alias — not as a global install, which ends up with two copies of the
core ([docs/cli.md](../../docs/cli.md#running-it)).

`taskop-shell` is a peer dependency of `taskop-operations` (one copy per project), so it is listed explicitly. Add
`typebox` when tasks declare typed vars (`Type.String()`): it comes with `taskop-core`, but your code imports it, so it
belongs in your `package.json` too. ESM only, Node `>=22.18.0`. Nothing is installed on the hosts: commands go
through the system `ssh`, so `~/.ssh/config`, ssh-agent and jump hosts work as usual. Requirements: hosts run
scripts with `bash` (`set -euo pipefail`), and `become` uses `sudo -n`, so the user needs passwordless sudo; the client
needs OpenSSH `ssh`, and `rsync(ctx)` needs `rsync` on both sides
([execution-and-transports.md](../../docs/execution-and-transports.md)).

### The config

`taskop.config.ts` default-exports `defineConfig({ … })` from `taskop-core`: hosts, groups, modules of tasks,
flows, preflight checks, vars. A minimal one is in the [core README](../taskop-core/README.md#a-minimal-config), and
every field is described in [config.md](../../docs/config.md).

- **Lookup.** Without `--config <path>`, taskop looks for `taskop.config.ts` from the current directory up to the
  repository root (the directory containing `.git`).
- **`--loader node|tsx`.** `node` (the default) lets Node strip the types: imports name the `.ts` file and the syntax
  must be erasable. `tsx` loads code Node can't (`.js` imports of `.ts` files, enums); a failed `node` load suggests it.

### Commands

```bash
taskop list --tree                         # tasks under their modules, hosts, groups, flows, kept connections
taskop run base --check --diff             # what the base module would change, with diffs
taskop run base:sshd 'web:*' --hosts web1  # selected tasks on one host
taskop run @setup --hosts web2 --yes       # a flow, confirmations answered
taskop exec 'uptime' --hosts web           # one shell command on hosts
taskop facts --hosts web1                  # facts about the host
taskop vars base --hosts web1              # resolved vars and where each came from
taskop disconnect                          # close kept connections (defaults.keepConnections)
```

Selectors: `base` (a module), `base:sshd` (a task), `base:*`, `*:health`, `@setup` (a flow), a trailing `!` confirms a
dangerous task ([runner.md](../../docs/runner.md#the-plan)). Main options of `run`:

| Option | What it does |
|---|---|
| `--hosts a,b` | Narrows the hosts (names or groups). |
| `--check`, `--diff` | Read-only run: what would change; diffs of what changes. |
| `--tags`, `--skip-tags`, `--start-at`, `--with-deps` | Narrow or widen the selection. |
| `--var key=value` | A value for a declared var (repeatable). |
| `--yes` | Answers every confirmation. |
| `--step` | Asks before each task. |
| `--bootstrap` | Connects with the hosts' bootstrap connection (a fresh server). |
| `--timeout 2m` | A timeout for every command. |
| `--verbose`, `--slowest` | Also show read-only commands, output and debug messages; list the slowest steps. |

The full table and how each flag maps to the core are in [cli.md](../../docs/cli.md#commands).

### In a terminal and without one

In a terminal, questions (`ask`, `--step`, dangerous tasks, hosts chosen at run time) are prompts, and the bottom line
is a live spinner. Without one (a pipe, CI) the output is plain text without colors, a confirmation is `true` only with
`--yes`, and any other question fails the task with a hint — so pass `--yes`, `--hosts` and `--var` explicitly
([cli.md](../../docs/cli.md#the-terminal)).

### The run log

Every `run` and `exec` writes the full record of its events — commands and their output, steps, diffs, errors with
codes — as NDJSON to `.taskop/logs/<time>-<selectors>.ndjson` next to the config (`defaults.logDirectory`); the newest
50 are kept, secrets are masked. Keep the whole `.taskop/` folder out of git: it holds the logs and the ssh
sockets in `.taskop/cm`. What it is good for and how to read it is described in
[cli.md](../../docs/cli.md#the-run-log).

### Exit codes

`0` every host succeeded; `1` a host or a preflight check failed; `2` wrong arguments, a config that can't be loaded,
a rejected plan; `130` aborted (Ctrl+C, a cancelled prompt). The first Ctrl+C aborts the run cleanly, a second one exits
at once. The details and the check for timers or sockets left open by task code are in
[cli.md](../../docs/cli.md#exit-codes).

### Package entries

Besides the binary, the package exports the reporters and the messages, for a tool of your own that drives runs
through `taskop-core/client` and wants the same console output, run log or English texts:

| Entry | What it gives |
|---|---|
| `taskop/reporters` | `createConsoleReporter`, `createLogFileReporter`, `defineReporter` for a reporter of your own, `ConsoleReporterRunError`, and their option and result types. |
| `taskop/messages` | `renderText`, `renderError`, the catalogs `ShellMessages`, `CoreMessages`, `OperationsMessages`, `CliMessages`, and the `MessageCatalog`, `RenderText`, `ErrorData` types. |

```ts
import { createTaskop } from 'taskop-core/client';
import { createConsoleReporter } from 'taskop/reporters';
import { renderError } from 'taskop/messages';
```

The types of `taskop/messages` need `taskop-operations` installed: `OperationsMessages` is typed by its
`OperationsCodes`, so the CLI fails to compile when an operations code has no message. At run time it isn't needed
(it is an optional peer dependency); without it, a project with `skipLibCheck: false` gets an error for the missing
module, and with `skipLibCheck: true` the params of that catalog are untyped.

There is no `taskop` root entry, and nothing else of the package can be imported: the commands, views and the rest
of `dist/` are internal. The [reporters](#reporters) section describes the options and what each reporter does.

## Extending the code

### Layout

```
src/
  cli/         the process: arguments, commands, the session with the facade, prompts, signals, exit codes
  reporters/   the events of a run → output (`run`, `exec`): console, log file
  views/       the value of a query → lines (`list`, `facts`, `vars`), the help legend
  format/      shared by reporters and views: theme, host colors, tables, durations, truncation
  messages/    the catalogs: codes of the shell layer, the core, the operations and the CLI → English text
  reporters.ts, messages.ts   the package entries `taskop/reporters` and `taskop/messages`
```

A command is a run or a query. A run gives a stream of events, so a subscriber — a reporter — shows it; a query returns
one value, and a view shows it.

The folders follow a layer order: `messages` < `format` < `reporters`, `views` < `cli`. A folder imports only the
ones below it (`reporters` and `views` not each other), another folder only through its `index.ts`; tests are free of
the rule. The files in the root of `src/` are the package entries, above every folder, and take them only through
their `index.ts` too; an entry re-exports by name only what is public, and `exports` of `package.json` lists it, so
the folders' `index.ts` can serve the CLI without becoming API. `src/package-entries.node.test.ts` checks what each
entry gives and that nothing else resolves. ESLint checks it (`boundaries/dependencies`), with samples in
`src/layer-boundaries.test.ts`. Outside the package:

- the core only through `taskop-core/client` (tests may also use `taskop-core` and `/testing`);
- the shell layer only through `taskop-shell/quote` and `/errors`;
- `taskop-operations` only as types (`import type`): it is an optional peer dependency that comes with the
  user's config, and a value import would crash the published CLI without it.

### Messages

All user-facing text lives here, in English. Errors of the shell layer, the core and the operations are `TaskopError`s
with a code and `details`; `log`/`ask` messages, plan warnings and errors are `TaskopText` (a string, or
`{ code, params }`). The contract is in [events-and-reporting.md](../../docs/events-and-reporting.md#the-text-contract).

| Catalog | Codes | Typed by |
|---|---|---|
| `ShellMessages` | `shell.*` | `ShellErrorDetails` from `taskop-shell/errors` |
| `CoreMessages` | `core.*` | `CoreErrorDetails & CoreTextParams` from `taskop-core/client` |
| `OperationsMessages` | `operations.*` | `OperationsCodes` from `taskop-operations` |
| `CliMessages` | `cli.*` | `CliCodes` from `src/messages/cli-codes.types.ts` |

- Each catalog is a `MessageCatalog` of its map: a function per code, getting the params and `render` for nested texts.
  **A new code without a message, or a message without a code, doesn't compile.**
- `renderText(text)` shows a string as it is and a code by its catalog; an unknown code (a newer core) shows as the
  code and its params, so nothing is lost.
- `renderError(error)` renders a coded error, thrown or serialized, by its catalog; an error without a code by its
  `message`; then the `cause` chain, one `caused by …` line per cause. So user code wrapping an error passes it as
  `cause` instead of pasting its `message` (which is only the code).
- The CLI's own strings — help, legend, lines of reporters and views, prompts, option errors — are codes too:
  `cliText(code, params?)` checks the params against `CliCodes` and returns the string. An enumeration (options,
  commands, skip reasons, var levels, fact fields) is one code with a union param (`cli.help.option { option }`), not a
  code per value; `labelOf(labels, value)` shows a value the catalog doesn't know yet as it is.
- The CLI's own errors are `CliError` with a code from `CliErrorDetails`, rendered by the same `renderError`.
- `src/messages/render-text.test.ts` holds sample params for every code of every catalog, typed `Samples<…>` by the
  same map, so a code without a sample doesn't compile either. It checks that the catalogs don't overlap, that every
  text renders without the fallback, and that **every param value appears in the rendered text** — unless the code
  lists the param in `NotPrinted` (a union value that picks a wording, a formatted number).

A new code of the shell layer, the core or the operations goes into the map of its package, into the catalog here and
into the samples of the test; a new CLI text into `CliTextParams` (`CliErrorDetails` for an error), `CliMessages` and
`CliSamples`. The run log keeps codes, not text.

### Commands

The commands and views below are internal to the CLI; of the code, only the reporters and the messages are exported
([package entries](#package-entries)).

```
src/cli/
  index.ts → main.ts       the process: signals, runCli, process.exitCode, the check for hanging resources
  run-cli.ts               one CLI call: argv → exit code, doesn't touch the process
  parse-cli.ts             commander from the list of commands
  commands/                index.ts (the list), define-command.ts (the contract), shared-options.ts, option-parsers.ts,
                           one folder per command: list/, run/, exec/, facts/, vars/, disconnect/
  session/                 the facade: with-cli-taskop.ts, execute-run.ts, run-mode.ts, to-selection.ts
  prompts/                 the terminal Interaction on @clack/prompts
```

A command is declared in one place with the CLI's own `defineCommand` (not the shell layer's):

```ts
export const factsCommand = defineCommand<[], FactsCommandOptions>({
	name: 'facts',
	description: cliText('cli.help.command', { command: 'facts' }),
	reportDuration: true,
	configure: (command) => command.addOption(hostsOption('facts-hosts')),
	run: async ({ environment, taskop, args, options }) => ExitCode.Success,
});
```

`configure` adds its arguments and options (`--config`, `--loader`, `--verbose` are added for every command); `run`
gets an open facade session and returns the exit code; `reportDuration` prints the time of a query longer than a
second. commander doesn't infer parsed types, so `Args` (a tuple: `[selectors: readonly string[]]`) and `Options` are
given explicitly. `runCli` parses, opens the session with `withCliTaskop` (a config that fails to load ends the command
with 2, `run` is not called), runs the command and closes the session.

- A folder per command, `src/cli/commands/<name>/<name>-command.ts`; its types in `<name>-command.types.ts`, constants
  in `<name>-command.constants.ts`; an option of several commands in `shared-options.ts`.
- A command gets data, picks the exit code (`ExitCode` in `cli.constants.ts`) and prints ready lines; the lines of a
  query come from `src/views`.
- Only `index.ts`/`main.ts` touch the process; the rest gets everything through `CliEnvironment`, so tests call
  `runCli` directly.
- stdout is what the command prints; status messages and errors go to stderr. A query that waits for hosts goes through
  `withQueryOutput`: a spinner in a terminal, result blocks printed above it as they come, errors after it.

Adding one: create the command folder, add it to `Commands` in `src/cli/commands/index.ts` (the order of the help), add a
view for a query, add its text to `CliTextParams`/`CliMessages`, test its behavior in `run-cli.test.ts` and its output
next to the view, and describe it in [docs/cli.md](../../docs/cli.md).

### Views

A view turns the value of a query into lines: `formatTaskList` (`list`), `formatFacts`/`factGroups` (`facts`),
`formatInspectedVars` (`vars`), and the help legend.

- A view is a pure function "data and `ViewOptions` (`theme`, `columns`) → lines": no facade, no commander, no
  `CliEnvironment`, no stdout, no exit code.
- It builds everything the user of the command sees from data (even the "Open connections" line of `list`); messages
  about the command itself (time, errors) stay in the CLI. Words come from the catalog through `cliText`.
- A view with hosts calls `theme.registerHosts` and prints a host with `theme.hostName`, so it has the color it has in
  runs (by name, stable from run to run, distinct for up to 8 hosts in a run).
- When another frontend needs structure rather than lines, split data and text, as `factGroups` and `formatFacts` do.

### Reporters

A reporter subscribes to the events of a run (`RunHandle`) or of a whole session and turns them into output. The core
knows nothing of reporters; the CLI attaches both in `src/cli/session/execute-run.ts`. Another frontend subscribes to
the `RunHandle` itself, or takes these from `taskop/reporters` ([package entries](#package-entries)). How reporters fit the events and `RunState` is described in
[events-and-reporting.md](../../docs/events-and-reporting.md#reporters).

Every reporter is made with `defineReporter(setup)`, which returns a factory `(source, options) => reporter`:

```ts
export const createJsonReporter = defineReporter((options: JsonReporterOptions) => ({
	onEvent: (event): void => {
		options.output.write(`${JSON.stringify(event)}\n`);
	},
}));

const reporter = createJsonReporter(run, { output: process.stdout });

reporter.dispose();
```

`setup` runs once per reporter, before subscribing; its closure holds the state. It returns `onEvent` (a thrown error
doesn't stop the run: the event bus reports it as a warning), optional `onDispose` (after unsubscribing, no events after
it) and optional `api` (what the reporter gives besides `dispose`, like `filePathOf` of the log; then the generics are
explicit: `defineReporter<Options, Api>(…)`). **Whoever creates a reporter calls `dispose`**, in `finally`: the run
ending doesn't do it for you.

**`createConsoleReporter(run, options)`** — one run in the terminal: lines with a `[web1]` prefix, a spinner showing
what runs now, the plan and the summary from `RunState`. One run per reporter: an event of another `runId` throws
`ConsoleReporterRunError`. Its spinner is its own, not clack's, which puts stdin into raw mode and exits with 0 on
Ctrl+C.

| Option | Default | What it does |
|---|---|---|
| `output` | required | Where to write. |
| `errorOutput` | `output` | Where a rejected run's errors go; the CLI passes stderr. |
| `interactive` | `output.isTTY` | The spinner and terminal width. |
| `colors` | as `interactive` | Colors. |
| `verbose` | `false` | Read-only and quiet commands, their output, debug messages (a failed quiet command shows anyway). |
| `slowest` | `false` | The slowest steps in the summary. |
| `slowThresholdMs` | `10000` | Durations above it are highlighted. |
| `now` | `Date.now` | The clock of the spinner's timer. |

**`createLogFileReporter(source, options)`** — NDJSON of the events, one file per run of the source (a run or a
session), already masked. The file opens at `run.started` or `run.rejected` (earlier events wait in memory), writes
are synchronous, a write failure closes the file and is reported once, the run goes on. `filePathOf(runId)` gives the
path, or `undefined` until the run has announced what it will run.

| Option | Default | What it does |
|---|---|---|
| `directory` | required | The log directory, created when the reporter attaches (a failure there throws at once). |
| `maxFiles` | `50` | How many newest files to keep. |
| `now` | `new Date()` | The time for the file name. |

Rules for reporter code:

- A folder per reporter, `src/reporters/<name>/`, its main file `<name>-reporter.ts` exporting a factory made with
  `defineReporter` (no direct `source.subscribe`); `index.ts` exports only what is needed outside, and
  `src/reporters/index.ts` gathers the folders.
- Types in `<name>-reporter.types.ts` (or next to the code in a subfolder), constants in one
  `<name>-reporter.constants.ts` with names clear out of context (`TableColumnGap`, not `Gap`), each error class in its
  own `<name>.error.ts`.
- A large reporter is split by task, like `render/` (events → lines) and `spinner/` of the console one. In
  `render/handlers/` a handler decides — it updates what is kept between events and whether to show an event — and a
  formatter draws; a large formatter goes to `render/format/`.
- A reporter writes only to what its options gave it: no `process.*`, no `console`. It computes nothing itself:
  totals and state come from `RunState` via `reduceRunState`, so every frontend reports the same. An event of an
  unknown type is ignored: new core events must not break it.
- A write error is reported only once: after the first failure the reporter closes the resource.

Adding a reporter: a folder with `<name>-reporter.ts` on `defineReporter`, its options and constants files, an
`index.ts` wired into `src/reporters/index.ts`, tests next to the code (a run without a host: `createTaskop` with an
in-memory config and `createFakeRuntime` from `taskop-core/testing`, as in `log-file-reporter.test.ts`), and a
paragraph in this README.
