# CLI

The `taskop` package provides the `taskop` binary: one frontend over the core. It parses arguments into a `Selection`
and a `RunMode`, opens a session with `createTaskop`, asks questions in the terminal, prints the run and maps the
result to an exit code. Everything it does goes through `taskop-core/client`, so the same runs can be driven from code
([overview.md](overview.md#lifecycle-of-a-run)); the other docs describe the core in its own terms (`mode.check`,
`selection.hosts`), and the table [below](#options-and-the-core) maps them to the flags.

## Running it

`taskop` is installed into the project, next to the config (`npm install taskop taskop-core taskop-operations
taskop-shell`), and its binary lands in `node_modules/.bin`, which the shell doesn't search. Ways to call it:

1. **A prefix:** `npx taskop list`, `pnpm exec taskop list`, `yarn taskop list`, or a `"taskop": "taskop"` script in
   `package.json` run with `pnpm taskop list`. Nothing to set up.
2. **[direnv](https://direnv.net):** an `.envrc` in the project with `PATH_add node_modules/.bin`, then `direnv allow`.
   Inside the project `taskop list` runs the project's version; outside it, `taskop` is gone again.
3. **A shell alias:** `alias taskop='npx --no taskop'` in `~/.zshrc` or `~/.bashrc`. It works in any project that has
   taskop installed and fails anywhere else: `--no` keeps npx from downloading taskop where it isn't installed.

Don't install it globally (`npm install --global taskop`). The config imports `taskop-core` from the project's
`node_modules`, while a global CLI brings its own copy from the global `node_modules`: the process then has two
copies of the core and fails with `DuplicateCoreError` ([config.md](config.md#loading)) — even with the same version,
since the core tells copies apart by their path.

## Config file

Without `--config <path>`, taskop looks for `taskop.config.ts` from the current directory up to the repository root (the
directory containing `.git`); `--config` resolves against the current directory. `--loader node|tsx` picks how the
file is loaded ([config.md](config.md#loading)); a failed `node` load suggests `--loader tsx`.

## Commands

`taskop <command> [options]`. Global options work with every command:

| Option | Meaning |
|---|---|
| `--config <path>` | the config file |
| `--loader node\|tsx` | how the config is loaded |
| `--verbose` | also shows read-only check commands, their output and debug messages |

| Command | What it does | Main options |
|---|---|---|
| `run <selectors…>` | runs the selected tasks ([runner.md](runner.md)) | `--hosts`, `--tags`, `--skip-tags`, `--start-at`, `--with-deps`, `--check`, `--diff`, `--step`, `--yes`, `--fail-fast`, `--force-deferred`, `--bootstrap`, `--preflight-only`, `--skip-preflight`, `--timeout`, `--var`, `--slowest` |
| `exec '<command>'` | runs one shell command on hosts (`taskop.exec`) | `--hosts` (required), `--fail-fast`, `--bootstrap`, `--timeout`, `--slowest` |
| `list` | kept connections, hosts and groups, tasks, flows | `--tree` (tasks under their modules; modules are shown only then), `--hosts` (only tasks allowed there) |
| `facts` | host facts (`taskop.facts`, [context-and-primitives.md](context-and-primitives.md#facts)) | `--hosts`, `--bootstrap` |
| `vars [selectors…]` | resolved vars (`taskop.vars`, [config.md](config.md#vars)) | `--hosts`, `--var` |
| `disconnect` | closes kept connections (`taskop.disconnect`, [execution-and-transports.md](execution-and-transports.md#controlmaster)) | `--hosts` |

Selectors are passed to the core as they are: `base`, `base:sshd`, `base:*`, `*:health`, `@setup`, a trailing `!`
([runner.md](runner.md#the-plan)). Commands live in [`taskop/src/cli/commands/`](../packages/taskop/src/cli/commands).

## Options and the core

| Flag | Core |
|---|---|
| `<selectors…>`, `--hosts a,b`, `--tags`, `--skip-tags`, `--start-at`, `--with-deps` | `Selection`: `selectors`, `hosts`, `tags`, `skipTags`, `startAt`, `withDeps` |
| `--check`, `--diff`, `--step`, `--fail-fast`, `--force-deferred`, `--bootstrap`, `--preflight-only`, `--skip-preflight` | `RunMode`: `check`, `diff`, `step`, `failFast`, `forceDeferred`, `bootstrap`, `preflightOnly`, `skipPreflight` |
| `--timeout <duration>` | `RunMode.timeoutMs` |
| `--var key=value` (repeatable) | `RunMode.vars` |
| `--yes` | the `Interaction` answers every confirmation (below) |
| Ctrl+C | the `signal` passed to `taskop.run` (below) |
| `--verbose`, `--slowest` | the console reporter only |

`--hosts`, `--tags` and `--skip-tags` take comma-separated names (`--hosts web1,web2`); `--timeout` takes a duration
(`30s`, `2m`); `--var` is repeated, one `key=value` each. New flags keep the rule: a plural name takes a
comma-separated list and may be repeated; a singular one is repeated, since its values may contain commas
(`--var tables=users,orders`); there are no one-letter aliases. A secret given with `--var` stays in the shell history:
read it in a var function instead ([secrets.md](secrets.md#how-secrets-leak)).

What each mode does is described in [runner.md](runner.md#modes), and what a selection selects in
[runner.md](runner.md#the-plan). Fields
not set by a flag are off (`resolveRunMode`). The mapping is in
[`taskop/src/cli/session/`](../packages/taskop/src/cli/session) (`to-selection.ts`, `run-mode.ts`).

## The terminal

The CLI gives the core an `Interaction` ([interaction.md](interaction.md)):

- stdin and stdout are a TTY → `clackInteraction`, prompts in the terminal; with `--yes` confirmations are answered
  without asking;
- otherwise → the core's `nonInteractive({ yes })`: a confirmation is `true` with `--yes` and fails the task without it;
  any other question always fails the task. The error carries the hint given by the code that asked, or a default one:
  "Confirm with `--yes`." for a confirmation (a dangerous task's adds "or `!` at the end of the selector"), "A choice
  is possible only in an interactive terminal." / "Input is possible only in an interactive terminal." for the rest;
  a hint like "pass `--var`" comes only from code that gives it.

So `--step` and hosts chosen at run time (`chooseFrom`) need a terminal or explicit flags. After hosts are chosen in a
terminal, the CLI prints the equivalent non-interactive command line. Ctrl+C or Esc in a prompt aborts the run like
Ctrl+C outside of one, and so does cancelling the choice of hosts (exit code 130).

## Output

A `run` or `exec` subscribes two reporters to the `RunHandle` (for how reporters work, see
[events-and-reporting.md](events-and-reporting.md#reporters)):

- **console** — `--verbose` adds read-only check commands, command output and debug messages; `--slowest` adds the
  slowest steps to the summary;
- **log file** — one NDJSON file per run, `<ISO time>-<label>.ndjson` (the label is the selectors joined with `+`, or
  `exec`), in `defaults.logDirectory` (`.taskop/logs` by default, relative to the config directory), complete even
  after a second Ctrl+C. The newest 50 logs are kept, older ones are deleted. After the run the CLI prints the log's
  path (`Log: .taskop/logs/…`). A log that can't be written doesn't stop the run. What it holds and how to use it is
  described [below](#the-run-log).

Queries (`list`, `facts`, `vars`, `disconnect`) print their result without reporters or a log file.

## The run log

The console is for watching a run; the log is for afterwards. It is the full record of the run, including what the
console hides without `--verbose`:

- `run.started` with the request, the whole plan and the mode — what was asked and what was going to run;
- every connection, preflight check, task run, step and deferred action with its status and duration;
- every command: its text, whether it was read-only, its exit code or stop reason, and its output line by line
  (`command.output`, read-only and quiet commands included — only `secretStdout` output never becomes an event);
- diffs of steps (when the run had `--diff`), `log` messages, tables and dumps, questions asked (never the answers);
- errors with their `code`, `details` and `cause` chain, and `run.finished` with the whole `RunResult`.

**How it is written.** The log-file reporter
([`taskop/src/reporters/log-file/`](../packages/taskop/src/reporters/log-file)) appends every event of the run as one JSON
line, exactly as it came from the event bus — so secrets registered with `maskSecret` are already `***`
([secrets.md](secrets.md#how-secrets-leak)). Writes are synchronous: a log is complete even when the process is killed
by a second Ctrl+C. The file is opened at `run.started` (or `run.rejected`), so a rejected plan gets a log too. Text
stays coded (`{ "code": "core.plan.unmatched-selector", "params": { … } }`), user strings stay as they were, and
`timestamp` is milliseconds since the epoch.

```
{"type":"command.started","runId":"…","timestamp":1766400000123,"hostName":"web1","taskId":"base:packages","commandId":3,"stepId":2,"command":"apt-get install -y ufw","readOnly":false,"transmittedViaStdin":false}
{"type":"command.output","runId":"…","timestamp":1766400001410,"hostName":"web1","taskId":"base:packages","commandId":3,"stream":"stdout","line":"Reading package lists...","quiet":false}
{"type":"command.finished","runId":"…","timestamp":1766400002430,"hostName":"web1","taskId":"base:packages","commandId":3,"exitCode":0,"durationMs":2307}
```

**What it is good for:**

- **After a failure** — the exact command, its full output and the error chain, even when the run was quiet or the
  terminal scrolled away; with `CommandFailedError` only the tail of stderr is in the message, the log has it all.
- **Audit** — what changed where and when: `step.finished` with `changed`, per host, with timestamps and the plan that
  was approved.
- **Comparing runs** — the same selection run twice: statuses and durations side by side, slow steps over time.
- **Scripts and other tools** — one event per line is easy to filter:

  ```bash
  # failed steps of the last run
  jq -c 'select(.type == "step.finished" and .status == "failed")' "$(ls -t .taskop/logs/*.ndjson | head -1)"
  # every changing command sent to web1
  jq -r 'select(.type == "command.started" and .hostName == "web1" and (.readOnly | not)) | .command' <log>
  ```

- **Rebuilding the state** — the events are the same ones the console rendered, so reducing them gives the same
  `RunState` (hosts, tasks, steps, result) for a report of your own:

  ```ts
  import { readFileSync } from 'node:fs';

  import { createRunState, reduceRunState } from 'taskop-core/client';
  import type { RunEvent } from 'taskop-core/client';

  const events = readFileSync(logPath, 'utf8')
  	.trim()
  	.split('\n')
  	.map((line) => JSON.parse(line) as RunEvent);
  const state = events.reduce(reduceRunState, createRunState());
  ```

The newest 50 logs are kept in `defaults.logDirectory`; a log you want to keep longer has to be copied out. They are
masked, but they still say what ran where — keep the whole `.taskop/` folder out of git (it also holds the ssh
sockets in `.taskop/cm`), and do the same for a custom `defaults.logDirectory`.

## What the console shows

`taskop run base --slowest` on two hosts, the second failing:

```
Plan:
  [web1] base:packages, base:broken
  [web2] base:packages, base:broken

[web1] connected, new connection  0ms
[web2] connected, new connection  0ms

[web1] ▶ base:packages
[web1]   │ Reading package lists...
[web1]   │ Done
[web1]   │ W: apt warning
[web1]   $ apt-get install -y ufw  2.3s
[web1]   ✓ sshd config  changed  0ms
[web1]   packages are in place
[web1] ✓ base:packages  changed  2.3s

[web1] ▶ base:broken
[web1]   $ exit-badly  12.0s
[web1] ✓ base:broken  changed  12.0s
[web1] ▶ deferred restart-ssh
[web1]   $ systemctl restart ssh  0ms
[web1] ✓ deferred restart-ssh  changed  0ms
[web1] ■ changed  14.3s

[web2] ▶ base:packages
…
[web2] ▶ base:broken
[web2]   │ boom
[web2]   $ exit-badly  12.0s exit 3
[web2] ✗ base:broken  failed  12.0s
[web2]   CommandFailedError: Command on web2 exited with code 3: exit-badly
[web2]   boom
[web2] - deferred restart-ssh  skipped  0ms
[web2] ■ failed  14.3s

Summary:
  [web1] ✓ tasks: ok=0  changed=3  skipped=0  failed=0  14.3s  deferred: restart-ssh
  [web2] ✗ tasks: ok=0  changed=1  skipped=1  failed=1  14.3s  deferred: restart-ssh (not run)
      CommandFailedError: Command on web2 exited with code 3: exit-badly
      boom
Total time: 28.6s
Slowest steps:
  12.0s  [web1] base:broken  exit-badly
  12.0s  [web2] base:broken  exit-badly
  2.3s  [web1] base:packages  apt-get install -y ufw
  2.3s  [web2] base:packages  apt-get install -y ufw
  40ms  [web1] base:packages  dpkg-query -W ufw
```

The blocks, top to bottom:

1. **Plan** — `Plan:` with the mode flags in parentheses when set (`Plan (--check --diff):`), the flow and its
   description for `@flow`, and the task runs of each host, a dangerous one with a trailing `!` (`base:sshd!`). Each
   dangerous task adds a line `! base:sshd — <its reason>`, with ``(confirmed with `!`)`` when its selector confirmed
   it. Then `preflight:` lists the checks and their hosts (not with `--skip-preflight`), `vars:` the declared vars per
   level (the value, "computed at run time" or "not set"; levels overridden by `--var` dimmed), and plan warnings
   follow with `⚠`. A plan with errors prints `The plan can't be run:` and the errors (to stderr), and nothing runs.
2. **Connections** — one line per host: `connected`, whether the ssh connection is new or was kept by an earlier run,
   and the jump hosts it went through (`connected via bastion → web1, …`). Passed preflight checks are listed only with
   `--verbose`; a failed one is always shown (`✗ preflight <name>` and the error).
3. **Hosts**, one after another. Every line starts with the host in its own color (`[local]` for work outside any
   host). Inside a host:
   - `▶ base:packages` opens a task run, `▶ deferred restart-ssh` a deferred action;
   - indented under it: steps (`✓ sshd config  changed  0ms`), commands (`$ apt-get install -y ufw  2.3s`, with
     `exit 3` when they fail; a named command — `defineCommand`, a built-in one — shows its name without `$`, and its
     script only with `--verbose`; a multi-line script is cut to its first line and `…` without it), their output
     (`│`, red for stderr), `log` messages, tables and, with `--diff`, a unified diff under its step. A step inside another step is indented one level deeper. Read-only check commands and their
     output appear only with `--verbose`;
   - the closing line of the task: symbol, id, status, duration, and the error under it when it failed;
   - `■ <status>  <duration>` closes the host.
4. **Summary** — per host: its worst status, counters of tasks and deferred actions together (`ok`, `changed`,
   `would-change` in check mode, `skipped`, `failed`), duration, deferred actions (`(not run)` when skipped) and the first error; then a note when preflight
   failed ("Preflight checks failed — no task ran") or the run was aborted ("Run aborted"), `Total time` and, with
   `--slowest`, the 5 slowest steps of the run. Every command is a step there, read-only ones included even when
   the body hides them without `--verbose` (`dpkg-query -W ufw` above).

Status symbols and colors: `✓` ok (green), `✓` changed (yellow), `~` would-change (cyan), `-` skipped (dim),
`✗` failed (red); durations above `defaults.slowThresholdMs` are highlighted.

**In a terminal** the bottom line is a live spinner: what runs right now on the current host — hosts run one after
another — or the connection or preflight check in progress (`[web1] ◐ base:packages`), with a timer for a long
command and "waiting for the host" during a reboot. It disappears while a question is on screen and when the run ends; the lines above are the same as without a terminal, which is what you get in a pipe or a CI log.
Colors are off without a terminal. Code: [`taskop/src/reporters/console/`](../packages/taskop/src/reporters/console).

## Messages

The core and the packages report codes with parameters ([events-and-reporting.md](events-and-reporting.md#the-text-contract));
the words live in the CLI's message catalogs ([`taskop/src/messages/`](../packages/taskop/src/messages)): `ShellMessages`,
`CoreMessages`, `OperationsMessages`, `CliMessages` — a `MessageCatalog` per package, a function per code, checked
against the packages' code maps, so a new code without a message fails to compile. `renderText(text)` renders a text,
`renderError(error)` an error with its `caused by` chain; plain strings from user code pass through as they are.
The catalogs and both functions are exported from `taskop/messages` for other tools
([the CLI README](../packages/taskop/README.md#package-entries)).

## Ctrl+C

The first Ctrl+C (or SIGTERM) aborts the run's `signal` ([`taskop/src/cli/signals.ts`](../packages/taskop/src/cli/signals.ts));
what the core does then is described in [runner.md](runner.md#cancellation). A second signal exits at once with 130.

## Exit codes

| Code | When |
|---|---|
| 0 | every host succeeded |
| 1 | a host failed or a preflight check failed; `facts`: a host failed; `vars`: a var couldn't be resolved; an unexpected crash (printed with its stack) |
| 2 | wrong arguments, a config that can't be loaded, a rejected plan; unknown hosts or groups in `list`, `facts`, `vars` or `disconnect` |
| 130 | the run was aborted: Ctrl+C, a cancelled prompt or host choice |

([`taskop/src/cli/cli.constants.ts`](../packages/taskop/src/cli/cli.constants.ts)). After the run the CLI closes the session
and waits one turn of the event loop. If anything besides stdio still keeps the process alive — a timer or a socket
that task code left open — it prints the list to stderr and exits with the run's code instead of hanging
([`taskop/src/cli/exit-cli.ts`](../packages/taskop/src/cli/exit-cli.ts)).

## Code layout

The CLI's `src/` has its own layer order, checked by ESLint: `messages` < `format` < `reporters`, `views` < `cli`. The
process entry is [`taskop/src/cli/main.ts`](../packages/taskop/src/cli/main.ts).
