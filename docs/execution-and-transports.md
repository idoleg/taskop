# Execution and transports

How a call like `` remote(ctx)`systemctl restart nginx` `` becomes a process: the primitive builds a shell command, the
execution engine turns it into a step with events, and the host transport runs it over ssh or locally.

## Services

Each context is bound to services the primitives read ([`context/services.types.ts`](../packages/taskop-core/src/context/services.types.ts),
[`context/create-services.ts`](../packages/taskop-core/src/context/create-services.ts)):

- **run services**, shared by every context in the run: an event scope (events get the context's host, task or action),
  the clock, the queued `Interaction`, the secret masker, the local transport, the config directory, `runMemo`,
  abandoned work;
- **host services**, added for preflight, task and deferred contexts: the host transport, its connections (bootstrap
  and regular), `hostMemo`, the deferred queue.

Services never appear in task code; tests replace them through `/testing` ([testing.md](testing.md)).

## Commands

`remote` and `local` are tagged templates over the shell layer's `rawShell`: interpolated values reach the host as
variables, each one word, arrays become several words, and `raw(…)` and nested `RawShell` are inserted as they are.
Both also take a command as an array of its words, with no shell code in it. A `SecretValue` can't be an argument
([secrets.md](secrets.md#masking)). Which form when, where a value may go in a template and what stays dangerous:
[shell-safety.md](shell-safety.md). Catalog commands go through
`invoke(ctx, command, args)`, which builds, runs and parses them with the command's own exit codes and output format
([shell reference](../packages/taskop-shell/REFERENCE.md)).

```ts
import { remote } from 'taskop-core';

const { stdout } = await remote(ctx, { readOnly: true })`cat ${path}`;
await remote(ctx)(['docker', 'run', '-d', '--name', name, image]); // the array form: every string is one word
await local(ctx)(['git', '-C', directory, 'pull']);
await remote(ctx, { creates: '/srv/app/.env' })`cp /srv/app/.env.example /srv/app/.env`;
await remote(ctx, { env: { TOKEN: token }, timeout: '2m' })`./deploy.sh ${version}`;
```

Options ([`execution/exec.types.ts`](../packages/taskop-core/src/execution/exec.types.ts)): `readOnly`, `nothrow` (return a
non-zero exit instead of throwing), `quiet` (its output events are marked `quiet`: frontends hide them unless in
verbose mode or the command fails; the log keeps them), `secretStdout` (stdout never reaches events),
`input` (stdin), `env`, `creates`/`removes`/`unless`, `timeout`, `ignoreErrors`, `name` (the step name). `timeout` is a
`Duration`; without it the run's `mode.timeoutMs` applies, and without that there is no timeout; `0` disables it. A failed
command throws `CommandFailedError` with the command, the exit code and the tail of stderr.

### What runs

A transport gets a `TransportCommand` (`createTransportCommand(shell)`,
[`services/transport/transport-command.ts`](../packages/taskop-core/src/services/transport/transport-command.ts)): `text`, the
command as written with its values quoted, which the console, the log, `--check`, errors and the fake transport see;
and `script`, `toScript` of it, which runs — the values in a prologue of variables, the code referring to them, so no
value is parsed as code ([shell-safety.md](shell-safety.md#what-runs)). The executed script is not logged; its
prologue line holds the values, a secret in `env` too, and is never shown. A custom `Transport` runs `script`, never
`text`.

Each script runs as `bash -c '<set -euo pipefail; script>'` on the host; with `become` it is prefixed with `sudo -n`,
which fails at once instead of waiting for a password. `env` values are exported in the script. A local `SecretValue`
in `env` sends the script through stdin (`bash -s`), so the value never appears in the process list; that is why it
can't be combined with `input`. Remote secrets in `env` are computed on the host itself
([secrets.md](secrets.md#remote-sources)).

### `defineCommand`

A shell-layer command — built-in or your own, defined anywhere in your project
([overview.md](overview.md#your-own-commands-and-operations)) — is a `defineCommand` run with `invoke` (not to be
confused with the CLI's own `defineCommand` for `taskop` subcommands). Its fields
([`commands/command.types.ts`](../packages/taskop-shell/src/commands/command.types.ts)): `name`, `readOnly` (runs in
check mode and preflight), `build(args)` → `RawShell`, `parse(output, args)` → a typed result, `programs` (third-party
programs it needs, checked before the first run), `exitCodes` (exit codes that count as a valid result, not a
failure), and `quiet`, `secretStdout`, `signature`.

## Transports

```ts
interface Transport {
	exec(command: TransportCommand, { input?, signal?, timeoutMs?, onLine?, multiplex? }): Promise<CommandResult>;
	download(command: TransportCommand, localPath, { signal?, timeoutMs?, onLine? }): Promise<TransportDownloadResult>;
	sync(…);
	keptConnections(); disconnect(); close();
}
```

`CommandResult` is `{ exitCode, stdout, stderr, stopReason? }`; `stopReason` is `aborted` or `timeout`, with
`exitCode: null`. Types: [`services/transport/transport.types.ts`](../packages/taskop-core/src/services/transport/transport.types.ts).
A `Runtime` creates transports and runs local processes; `createDefaultRuntime()` is the real one, and `/testing` has
`createFakeRuntime` ([`services/transport/runtime.ts`](../packages/taskop-core/src/services/transport/runtime.ts)).

| Transport | Used for | Code |
|---|---|---|
| ssh | every configured host | [`services/transport/ssh/`](../packages/taskop-core/src/services/transport/ssh) |
| local | `local(ctx)` and the built-in `localHost` | [`services/transport/local-transport.ts`](../packages/taskop-core/src/services/transport/local-transport.ts) |
| process | the one place that spawns processes (`zx`), under both | [`services/transport/process/`](../packages/taskop-core/src/services/transport/process) |

Output is split into lines and emitted as `command.output` while the command runs. The caller's signal wins over the
command's own timeout, so aborting the run during a slow command is reported as aborted, not as a timeout.

### Host transport and `bootstrap`

Each host is wrapped in a host transport ([`services/transport/host-transport.ts`](../packages/taskop-core/src/services/transport/host-transport.ts))
that knows both connections of a `mode.bootstrap` run. It starts on the bootstrap connection; `connection(ctx).useRegular()`
switches to the regular one once a task has set it up (waiting until it answers), and a bootstrap connection that
can't be established falls back to the regular one. Both switches are reported as `host.reconnected`.
[`examples/server-baseline`](../examples/server-baseline/README.md#not-locking-yourself-out) calls `useRegular()`
right after it creates the deploy user, so the user has proven it can log in before sshd stops accepting root.

"Can't be established" means exit 255 with one of the messages ssh prints when a connection never opened (connect or
DNS failure, a reset during the key exchange, `Permission denied (`): a command cut in the middle may already have run
and must not run again over the other connection.

## SSH options

taskop calls the system `ssh`, so `~/.ssh/config`, agents and keys work as usual. These are the options it adds
([`services/transport/ssh/ssh-args.ts`](../packages/taskop-core/src/services/transport/ssh/ssh-args.ts)):

- `BatchMode=yes` (never a password prompt); `StrictHostKeyChecking=accept-new` (new hosts are remembered, a changed key
  fails);
- `ServerAliveInterval=15`, `ServerAliveCountMax=3`, `ConnectTimeout` from `connection.connectTimeout` (10s);
- `-p <port>`, `user@host`; a jump host is a `ProxyCommand` running `ssh … -W %h:%p` with the jump host's own options,
  nested for chains. Not `-J`: options from the command line don't apply to `-J` hosts, and the jump connection needs
  `BatchMode`, host key checking and its own master too;
- `LANG`/`LC_*` are not passed to the host: the stock ssh configs forward them, and macOS sets `LC_CTYPE=UTF-8`, a
  locale Linux doesn't have, so every perl on the host (apt, needrestart) would warn.

Host names, users and jump hosts are checked before they reach the command line (`core.ssh.unsafe-endpoint`).

### ControlMaster

Every host gets one master connection (`ControlMaster=auto`) whose socket lives in `.taskop/cm` in the config
directory, named `<host>-<hash>`; when the path would be longer than Unix sockets allow, a short directory in the system
temp directory is used. Commands share the master, at most 4 at a time per host: sshd refuses channels over
`MaxSessions` (10 by default), and the remaining sessions are left for forwarded jump connections and for other runs
sharing the master. `ControlPersist` is `60s` within a run; with `defaults.keepConnections` set to a duration
(`'10m'`), the masters stay open that long after the run — these are the **kept connections** — so the next run
starts without a handshake. `taskop.connections()` lists kept connections, `taskop.disconnect(query)` closes
them (`ssh -O exit`, jump hosts' masters too). A command with `multiplex: false` (a reboot probe) bypasses the master.

## File transfer

- `download(ctx, { command, localPath, validate? })` — a remote command's stdout streamed into a local file (a temporary
  `…part` file, checked by `validate`, then renamed). The result has `bytes` and `sha256`; `would-change` in check mode.
- `rsync(ctx, { localDirectory, remoteDirectory, delete?, exclude?, dryRun? })` — a directory through `rsync -e ssh`
  with the same ssh options; `changed` only when rsync reported changes (`changes` lists them). With `become` the remote
  side runs `sudo -n rsync`. Remote paths are limited to a safe character set (`core.rsync.unsafe-path`): openrsync
  and rsync before 3.2.4 pass the remote path to the host's shell unquoted.
  `dryRun: true` is read-only: it runs for real in check mode and in preflight and only lists the changes.
- Single files are written by operations (`file(ctx).content` — a temporary file, checked by `validate`, then moved
  into place; see the [operations reference](../packages/taskop-operations/REFERENCE.md#filectxcontent)).

`download` writes, so it takes only a change context (`TaskContext`, `DeferredActionContext`): passing a preflight
context is a type error, and JS callers get `PreflightMutationError`. `rsync` accepts any host context, and without
`dryRun` throws `PreflightMutationError` in a preflight check.

## become

`connection.become: true` makes every command on the host run as root through `sudo -n` (bash and rsync alike), so
the user needs passwordless sudo: there is no password prompt through `sudo -S`, since stdin carries files and secrets.
There is no per-command switch, and `localHost` never uses `become`.
`facts(ctx).user` is the connection user (`SUDO_USER`), not root.

## Reboot

`reboot(ctx)` ([`primitives/reboot/`](../packages/taskop-core/src/primitives/reboot)) is a primitive, not an operation: it has
to drop the dead master connection.

- `require(reason?)` — marks the host as needing a reboot (reasons go to `/run/taskop-reboot-reasons`, which the reboot
  itself clears).
- `ifRequired(options?)` — reboots only if `rebootStatus(ctx)` says so: the Debian mark with its packages, reasons given
  to `require`, a newer kernel found by needrestart. Otherwise `ok`, in check mode too.
- `now(options?)` — reboots unconditionally.

A reboot asks for confirmation (declined → `skipped`), schedules `systemd-run --on-active=2 systemctl reboot`, drops the
connection, waits for a new boot id (`timeout` `5m`, polled every `interval` `5s`, each probe without the master) and
then for systemd to finish booting (`bootTimeout` `2m`); `degraded` is reported as a warning, not a failure. Events:
`host.rebooting`, `host.rebooted`. In check mode a reboot that would happen is `would-change`.

**Limitation:** a reboot closes only its own host's master. When the host is a jump host for other hosts of the plan,
their masters are left as they are: the primitive has no access to other hosts' transports. Such a master normally
exits by itself, since the connection forwarded through the jump host breaks with the reboot, and the host's next
command opens a new master through the jump host (hosts run one after another, so by then the reboot is over). A
master that hasn't noticed the break holds commands until `ServerAliveCountMax` gives up, and they fail.
