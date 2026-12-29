# `taskop-shell` commands

Generated from the code by `src/reference/reference.test.ts`; do not edit it by hand. Describe a command in its JSDoc,
then run `vitest -u` in the package: the test fails while this file differs from the code.

A task runs a command with `invoke` of `taskop-core`: `const space = await invoke(ctx, df, '/');`. A read-only
command gives its result and also runs in `--check` and preflight. A command that changes the host needs a
`ChangeContext` and gives an `InvokeOutcome` (`{ executed: true, result }`, or `executed: false` when `--check` or
`creates` skipped it); in preflight it is an error (`PreflightMutationError`). A command without `parse` gives the
`CommandOutput` itself (`stdout`, `stderr`, `exitCode`).

Under every command: the call with its types, what runs on the host and how it fails, then what `parse` gives on a
real output of a fixture (`fixtures/<name>.txt`), shortened. Programs a command needs beyond the base system
(`needs …`) are checked before its first run: `MissingProgramsError`. An exit code the command does not take as an
answer is a `CommandFailedError`; an output `parse` cannot read is an `OutputFormatError` with a `shell.output.*`
code, its details also name the command and the host. Every command with args may throw `shell.value.nul` or
`shell.value.type` for an argument that can't go into a script (a NUL, a value that is not text or a number);
`shell.interpolation.*` is a value put where it doesn't work as one exact word: inside single quotes, a comment,
a heredoc or arithmetic of a script template, or right after `\` or `$`.

## Contents

- [apt](#apt): [`aptGetInstall`](#aptgetinstall), [`aptGetUpdate`](#aptgetupdate), [`aptGetUpgrade`](#aptgetupgrade), [`aptUpdateAge`](#aptupdateage), [`aptUpgradeSimulation`](#aptupgradesimulation), [`dpkgQueryInstalled`](#dpkgqueryinstalled)
- [archive](#archive): [`duSize`](#dusize), [`fileContentHash`](#filecontenthash), [`tarArchive`](#tararchive), [`tarCheck`](#tarcheck)
- [curl](#curl): [`curlDownload`](#curldownload), [`curlHttpStatus`](#curlhttpstatus)
- [df](#df): [`df`](#df-1)
- [docker](#docker): [`dockerComposeVersion`](#dockercomposeversion), [`dockerInfo`](#dockerinfo), [`dockerInspect`](#dockerinspect), [`dockerLogin`](#dockerlogin), [`dockerLoginCheck`](#dockerlogincheck), [`dockerPs`](#dockerps), [`dockerPublishedPorts`](#dockerpublishedports), [`dockerRun`](#dockerrun)
- [docker-compose](#docker-compose): [`dockerComposeConfig`](#dockercomposeconfig), [`dockerComposeConfigHashes`](#dockercomposeconfighashes), [`dockerComposeContainers`](#dockercomposecontainers), [`dockerComposeDryRun`](#dockercomposedryrun), [`dockerComposeExec`](#dockercomposeexec), [`dockerComposeRestart`](#dockercomposerestart), [`dockerComposeUp`](#dockercomposeup), [`dockerImageIds`](#dockerimageids), [`dockerRegistryImages`](#dockerregistryimages)
- [dpkg](#dpkg): [`dpkgArchitecture`](#dpkgarchitecture)
- [file](#file): [`directoryEnsure`](#directoryensure), [`directoryState`](#directorystate), [`fileHashes`](#filehashes), [`fileNotEmpty`](#filenotempty), [`fileReadable`](#filereadable), [`fileRemove`](#fileremove), [`fileReplace`](#filereplace), [`fileState`](#filestate), [`fileWrite`](#filewrite), [`filesCopy`](#filescopy), [`filesMove`](#filesmove), [`pathExists`](#pathexists), [`pathRemove`](#pathremove)
- [find](#find): [`findListing`](#findlisting)
- [findmnt](#findmnt): [`findmnt`](#findmnt-1)
- [hostname](#hostname): [`hostname`](#hostname-1), [`hostnamectlSetHostname`](#hostnamectlsethostname)
- [invoking-user](#invoking-user): [`invokingUser`](#invokinguser)
- [ip](#ip): [`ipAddresses`](#ipaddresses), [`ipDefaultRoutes`](#ipdefaultroutes)
- [missing-programs](#missing-programs): [`missingPrograms`](#missingprograms)
- [needrestart](#needrestart): [`needrestartKernel`](#needrestartkernel)
- [network](#network): [`tcpConnect`](#tcpconnect)
- [nproc](#nproc): [`nproc`](#nproc-1)
- [op](#op): [`opConnectHeartbeat`](#opconnectheartbeat), [`opInject`](#opinject), [`opMissingReferences`](#opmissingreferences), [`opRead`](#opread), [`opRun`](#oprun), [`opWhoami`](#opwhoami)
- [openssl](#openssl): [`opensslCertificate`](#opensslcertificate)
- [os-release](#os-release): [`osRelease`](#osrelease)
- [proc](#proc): [`procBootId`](#procbootid), [`procDeviceTreeModel`](#procdevicetreemodel), [`procLoad`](#procload), [`procMeminfo`](#procmeminfo), [`procUptime`](#procuptime)
- [read-file](#read-file): [`readFile`](#readfile)
- [reboot](#reboot): [`rebootMark`](#rebootmark), [`rebootMarked`](#rebootmarked), [`rebootRequiredFile`](#rebootrequiredfile), [`systemdRunReboot`](#systemdrunreboot)
- [ss](#ss): [`ss`](#ss-1)
- [sysctl](#sysctl): [`sysctlSystem`](#sysctlsystem)
- [systemctl](#systemctl): [`systemctl`](#systemctl-1), [`systemctlFailed`](#systemctlfailed), [`systemctlShow`](#systemctlshow), [`systemctlSystemRunning`](#systemctlsystemrunning)
- [systemd-detect-virt](#systemd-detect-virt): [`systemdDetectVirt`](#systemddetectvirt)
- [timedatectl](#timedatectl): [`timedatectlSetNtp`](#timedatectlsetntp), [`timedatectlSetTimezone`](#timedatectlsettimezone), [`timedatectlShow`](#timedatectlshow)
- [ufw](#ufw): [`ufwAllow`](#ufwallow), [`ufwDefault`](#ufwdefault), [`ufwDefaults`](#ufwdefaults), [`ufwDelete`](#ufwdelete), [`ufwEnable`](#ufwenable), [`ufwShowAdded`](#ufwshowadded), [`ufwStatus`](#ufwstatus)
- [uname](#uname): [`uname`](#uname-1)
- [user](#user): [`userState`](#userstate), [`useradd`](#useradd), [`usermod`](#usermod)

## apt

### `aptGetInstall`

Installs packages without questions.

```ts
const outcome = await invoke(ctx, aptGetInstall, names); // names: readonly string[] → InvokeOutcome<CommandOutput>
```

Runs `export DEBIAN_FRONTEND=noninteractive; apt-get -o DPkg::Lock::Timeout=300 install -y tree` · changes the host · errors: exit code ≠ 0

### `aptGetUpdate`

Updates the lists and touches the stamp: Debian's apt doesn't touch it on a manual update (Ubuntu's update-notifier does).

```ts
const outcome = await invoke(ctx, aptGetUpdate); // → InvokeOutcome<CommandOutput>
```

Runs `apt-get`, `mkdir`, `touch` ([script](src/commands/apt/apt.ts)) · changes the host · errors: exit code ≠ 0

### `aptGetUpgrade`

Upgrades the packages without questions, keeping the configs changed on the host.

```ts
const outcome = await invoke(ctx, aptGetUpgrade, verb); // verb: AptUpgradeVerb → InvokeOutcome<CommandOutput>

/** `dist-upgrade` may install and remove packages to upgrade, `upgrade` never does. */
type AptUpgradeVerb = 'dist-upgrade' | 'upgrade';
```

Runs `apt-get` ([script](src/commands/apt/apt.ts)) · changes the host · errors: exit code ≠ 0

### `aptUpdateAge`

Milliseconds since the last successful `apt-get update` by its stamp; no stamp — as old as the epoch.

```ts
const result = await invoke(ctx, aptUpdateAge); // → number
```

Runs `stat`, `date` ([script](src/commands/apt/apt.ts)) · read-only · errors: exit code ≠ 0

Result on `apt/update-age.fresh`:

```json
4000
```

### `aptUpgradeSimulation`

The packages an upgrade would install: `-s` only simulates, so it is read-only and runs in `--check`.

```ts
const result = await invoke(ctx, aptUpgradeSimulation, verb); // verb: AptUpgradeVerb → string[]
```

Types above: [`AptUpgradeVerb`](#aptgetupgrade).

Runs `apt-get -o DPkg::Lock::Timeout=300 -s dist-upgrade` · read-only · errors: exit code ≠ 0

Result on `apt/upgrade-simulation.nothing`:

```json
[]
```

### `dpkgQueryInstalled`

Which of the packages are installed, without the architecture (`curl:amd64` → `curl`). An unknown package is not
an error: it is simply not installed. `config-files` (removed, the config kept) is not installed either.

```ts
const result = await invoke(ctx, dpkgQueryInstalled, names); // names: readonly string[] → string[]
```

Runs `dpkg-query -W -f='${Package} ${db:Status-Status}\n' docker-ce ufw no-such-package 2>/dev/null` · read-only · errors: exit code not in 0, 1, `shell.output.few-fields` `{ line: number; columns: number }`

Result on `dpkg-query/installed-and-absent` (exit 1):

```json
["docker-ce", "ufw"]
```

## archive

### `duSize`

Size of a file or directory in bytes, as `du -sb` counts it (apparent size).

```ts
const result = await invoke(ctx, duSize, target); // target: string → number
```

Runs `du -sb -- /srv/app` · read-only · errors: exit code ≠ 0, `shell.output.not-number` `{ field: string }`

Result on `du/size.directory`:

```json
8202
```

### `fileContentHash`

SHA-256 of the manifest `sha256sum` prints for the regular files, sorted by path in the C locale, the paths as
in the archive (`app/data/file`); symlinks are not followed. The same on a laptop over the unpacked archive:
`find app -type f -print0 | LC_ALL=C sort -z | xargs -0 shasum -a 256 | shasum -a 256`.

```ts
const result = await invoke(ctx, fileContentHash, args); // args: ArchiveArgs → ContentHash

interface ArchiveArgs {
	// a file or a directory; not `/`
	readonly path: string;
	// tar's `--exclude`: a pattern without `/` is a name anywhere, one with `/` — the end of a path
	readonly exclude?: readonly string[];
}

interface ContentHash {
	readonly sha256: string;
	readonly files: number;
}
```

Runs `mktemp`, `find`, `sort`, `xargs`, `sed`, `sha256sum`, `cut`, `wc` ([script](src/commands/archive/archive.ts)) · read-only · errors: exit code ≠ 0, `shell.output.not-number` `{ field: string }`, `shell.output.no-sha256`, `shell.archive.invalid-path` `{ path: string }`

Result on `file/content-hash.directory`:

```json
{
	"sha256": "47475e0254cc0a3bfbe9d129b9220e220e1c5b1d647c5b812f69711943c473ba",
	"files": 2
}
```

### `tarArchive`

A gzipped tar of a file or a directory to stdout, for `download` of the core: the names in it are relative to the
parent (`app/…`). A file changed while being archived is a warning, not a failure: logs and databases do change.

```ts
const result = await invoke(ctx, tarArchive, args); // args: ArchiveArgs → CommandOutput
```

Types above: [`ArchiveArgs`](#filecontenthash).

Runs `tar` ([script](src/commands/archive/archive.ts)) · read-only · errors: exit code ≠ 0, `shell.archive.invalid-path` `{ path: string }`

### `tarCheck`

Reads a gzipped tar through: a cut or broken archive fails the command.

```ts
const result = await invoke(ctx, tarCheck, archivePath); // archivePath: string → CommandOutput
```

Runs `tar -tzf /tmp/app.tar.gz > /dev/null` · read-only · errors: exit code ≠ 0

## curl

### `curlDownload`

Downloads a file over HTTPS into place. Into a temporary file first: a failed download never leaves an empty
or a cut file at the path. An HTTP error fails the command.

```ts
const outcome = await invoke(ctx, curlDownload, args); // args: CurlDownloadOptions → InvokeOutcome<CommandOutput>

interface CurlDownloadOptions {
	readonly url: string;
	readonly path: string;
	// of the downloaded file, `0644` by default; its directory gets `0755`
	readonly mode?: string;
}
```

Runs `install`, `curl`, `chmod`, `mv` ([script](src/commands/curl/curl-download.ts)) · changes the host · needs `curl` · errors: exit code ≠ 0

### `curlHttpStatus`

HTTP status of a URL, requested from the host; `null` — no answer within 5 s. A redirect is not followed.

```ts
const result = await invoke(ctx, curlHttpStatus, url); // url: string → number | null
```

Runs `curl -s -o /dev/null -w '%{http_code}' --max-time 5 https://download.docker.com/linux/debian/gpg` · read-only · needs `curl` · errors: exit code not in 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99

Result on `curl/http-status.ok`:

```json
200
```

## df

### `df`

Total, used and available space of the filesystem containing a path.

```ts
const result = await invoke(ctx, df, path); // path: string → DiskSpace

/** Total, used and available space of the filesystem containing a path, in bytes. */
interface DiskSpace {
	readonly totalBytes: number;
	readonly usedBytes: number;
	// available to a regular user: the blocks reserved for root are not counted
	readonly availableBytes: number;
}
```

Runs `df -B1 --output=size,used,avail -- /` · read-only · errors: exit code ≠ 0, `shell.output.few-fields` `{ line: number; columns: number }`, `shell.output.not-number` `{ field: string }`, `shell.output.no-size-line`

Result on `df/root`:

```json
{
	"totalBytes": 485473984512,
	"usedBytes": 47781584896,
	"availableBytes": 412956442624
}
```

## docker

### `dockerComposeVersion`

Compose version: `5.6.0`, without `v`; `null` without docker or its compose plugin.

```ts
const result = await invoke(ctx, dockerComposeVersion); // → string | null
```

Runs `docker compose version --short` · read-only · errors: exit code not in 0, 1, 127

Result on `docker-compose/version.desktop`:

```json
"5.6.0"
```

### `dockerInfo`

Docker daemon info; `null` without docker, without a running daemon or without access to it.

```ts
const result = await invoke(ctx, dockerInfo); // → DockerDaemon | null

/** Docker daemon info from `docker info`. */
interface DockerDaemon {
	readonly version: string;
	// `json-file`, `local`, `journald`
	readonly logDriver: string;
	// `overlay2`, `overlayfs`
	readonly storageDriver: string;
	readonly rootDir: string;
}
```

Runs `docker` ([script](src/commands/docker/docker-info.ts)) · read-only · errors: exit code not in 0, 1, 127, `shell.output.not-json` `{ line?: number }`, `shell.output.schema` `{ line?: number; errors: string }`

Result on `docker/info.json-desktop`:

```json
{
	"version": "29.8.2",
	"logDriver": "local",
	"storageDriver": "overlayfs",
	"rootDir": "/var/lib/docker"
}
```

### `dockerInspect`

State of the given containers. A missing container is left out: `docker inspect` fails with code 1,
but still prints the others.

```ts
const result = await invoke(ctx, dockerInspect, names); // names: readonly string[] → ContainerState[]

/** Container state from `docker inspect`. */
interface ContainerState {
	// without the leading `/`
	readonly name: string;
	readonly status: ContainerStatus;
	readonly health: ContainerHealth;
}

/** `State.Status` of a container; `unknown` — a value of a newer Docker. */
type ContainerStatus = 'created' | 'dead' | 'exited' | 'paused' | 'removing' | 'restarting' | 'running' | 'unknown';

/** `State.Health.Status`; `none` — the container has no healthcheck, `unknown` — a value of a newer Docker. */
type ContainerHealth = 'healthy' | 'none' | 'starting' | 'unhealthy' | 'unknown';
```

Runs `docker inspect --format '{"Name":{{json .Name}},"State":{{json .State}}}' demo-api-1 demo-worker-1` · read-only · errors: exit code not in 0, 1, `shell.output.not-json` `{ line?: number }`, `shell.output.schema` `{ line?: number; errors: string }`

Result on `docker/inspect.healthy-and-plain`:

```json
[
	{
		"name": "demo-api-1",
		"status": "running",
		"health": "healthy"
	},
	{
		"name": "demo-worker-1",
… (4 more lines)
```

### `dockerLogin`

stdin: the username line, then the password; the username may come from a secret store too, so it is no argument.

```ts
const outcome = await invoke(ctx, dockerLogin, registry); // registry: string → InvokeOutcome<CommandOutput>
```

Runs `docker login` ([script](src/commands/docker/docker-login.ts)) · changes the host · errors: exit code ≠ 0

### `dockerLoginCheck`

Whether the stored credentials of a registry are the expected ones. stdin: the expected `auth` (base64 of
`user:password`); it is compared inside bash and never printed. With a credential helper `auths` holds no `auth`,
so the answer is «no» and the login runs every time.

```ts
const result = await invoke(ctx, dockerLoginCheck, registry); // registry: string → boolean
```

Runs `cat`, `awk` ([script](src/commands/docker/docker-login.ts)) · read-only · errors: exit code not in 0, 1

Result on `docker/login-check.not-logged-in` (exit 1):

```json
false
```

### `dockerPs`

The running containers.

```ts
const result = await invoke(ctx, dockerPs); // → RunningContainer[]

/** A row of `docker ps`. */
interface RunningContainer {
	readonly name: string;
	// human-readable: `Up 3 hours (healthy)`
	readonly status: string;
}
```

Runs `docker ps --format '{{json .}}'` · read-only · errors: exit code ≠ 0, `shell.output.not-json` `{ line?: number }`, `shell.output.schema` `{ line?: number; errors: string }`

Result on `docker/ps.mixed-health`:

```json
[
	{
		"name": "app-notes-1",
		"status": "Up 4 days"
	},
	{
		"name": "app-logs-1",
		"status": "Up 4 days (healthy)"
… (3 more lines)
```

### `dockerPublishedPorts`

Host ports published by running containers, one per port of a published range.

```ts
const result = await invoke(ctx, dockerPublishedPorts); // → PublishedPort[]

/** A host port published by a running container. */
interface PublishedPort {
	readonly container: string;
	// without brackets: `0.0.0.0`, `::`, `127.0.0.1`
	readonly address: string;
	readonly port: number;
	readonly proto: PublishedPortProtocol;
}

type PublishedPortProtocol = 'sctp' | 'tcp' | 'udp';
```

Runs `docker ps --format '{{.Names}}	{{.Ports}}'` · read-only · errors: exit code ≠ 0, `shell.output.few-fields` `{ line: number; columns: number }`

Result on `docker/published-ports.mixed`:

```json
[
	{
		"container": "app-metrics-1",
		"address": "127.0.0.1",
		"port": 8181,
		"proto": "tcp"
	},
	{
… (7 more lines)
```

### `dockerRun`

`docker run --rm`: a one-off container; `-i` when it reads stdin, the secrets of `secretEnvNames` included.

```ts
const outcome = await invoke(ctx, dockerRun, args); // args: DockerRunArgs → InvokeOutcome<CommandOutput>

interface DockerRunArgs {
	readonly image: string;
	// without it — the CMD of the image
	readonly command?: readonly string[];
	readonly volumes?: readonly DockerVolume[];
	// `-e NAME=value`: visible in argv, so no secrets here
	readonly env?: Readonly<Record<string, string>>;
	// read from stdin inside the container before the command: needs `sh` in the image and a `command`
	readonly secretEnvNames?: readonly string[];
	// `-i`: the container reads stdin
	readonly interactive?: boolean;
}

/** A bind mount: `source` is a path on the machine with docker, named volumes are not supported. */
interface DockerVolume {
	readonly source: string;
	readonly target: string;
	readonly readOnly?: boolean;
}
```

Runs `docker run --rm alpine:3.22 echo hello` · changes the host · errors: exit code ≠ 0, `shell.docker.invalid-env-names` `{ names: string[] }`

## docker-compose

### `dockerComposeConfig`

Validates the project: a broken compose file or a missing env file fails it.

```ts
const result = await invoke(ctx, dockerComposeConfig, project); // project: ComposeProject → CommandOutput

interface ComposeProject {
	readonly projectDirectory: string;
	// relative to `projectDirectory`; compose looks for `compose.yml` by default
	readonly files?: readonly string[];
	// the order matters: a later file overrides an earlier one
	readonly envFiles?: readonly string[];
}
```

Runs `cd /srv/demo && docker compose  config -q` · read-only · errors: exit code ≠ 0

### `dockerComposeConfigHashes`

The config hash of every service: what `com.docker.compose.config-hash` of its container should be.

```ts
const result = await invoke(ctx, dockerComposeConfigHashes, project); // project: ComposeProject → Map<string, string>
```

Types above: [`ComposeProject`](#dockercomposeconfig).

Runs `cd /srv/demo && docker compose  config --hash '*'` · read-only · errors: exit code ≠ 0, `shell.output.few-fields` `{ line: number; columns: number }`

Result on `docker-compose/config-hashes.two-services`:

```json
{
	"api": "55f82a155f08a71931bab3364bc5602f434aa27bb948b13d57520a6e5fb5a120",
	"worker": "4203e959bf5f10b0ebddca8dfed95cfdb8d9e00e7674c6e71164e227846ed70f"
}
```

### `dockerComposeContainers`

Every container of the project, stopped ones too.

```ts
const result = await invoke(ctx, dockerComposeContainers, project); // project: ComposeProject → ComposeContainer[]

/** A container of a compose project. */
interface ComposeContainer {
	// without the leading `/`
	readonly name: string;
	readonly service: string;
	// `com.docker.compose.config-hash`; compares with `config --hash`
	readonly configHash: string;
	// the id of the image it runs
	readonly imageId: string;
	// the image reference of the service, `registry.example.com/app/api:latest`
	readonly reference: string;
}
```

Types above: [`ComposeProject`](#dockercomposeconfig).

Runs `docker` ([script](src/commands/docker-compose/docker-compose.ts)) · read-only · errors: exit code ≠ 0, `shell.output.not-json` `{ line?: number }`, `shell.output.schema` `{ line?: number; errors: string }`

Result on `docker-compose/containers.two-services`:

```json
[
	{
		"name": "demo-api-1",
		"service": "api",
		"configHash": "55f82a155f08a71931bab3364bc5602f434aa27bb948b13d57520a6e5fb5a120",
		"imageId": "sha256:858f009f9709ce576febc734aa78b8f6d624b82571f9ddb6bda4377c833b3499",
		"reference": "redis:7-alpine"
	},
… (8 more lines)
```

### `dockerComposeDryRun`

What `up` would do: nothing is pulled, created or started, and there is nothing to wait for. The events go to stderr.
A failed dry run (no compose file, an invalid one) is not an error: the plan is unknown, its error says why.

```ts
const result = await invoke(ctx, dockerComposeDryRun, args); // args: Omit<ComposeUpArgs, "waitSeconds"> → DryRun

interface ComposeUpArgs extends ComposeProject {
	readonly services?: readonly string[];
	readonly pull?: ComposePull;
	// `--wait`; a number of seconds is `--wait-timeout`, `0` — no timeout
	readonly waitSeconds?: number;
}

/** `--pull`; without it — the default of compose, `missing`. */
type ComposePull = 'always' | 'missing' | 'never';

/** A dry run's plan, or the last line of its error (no compose file, an invalid one). */
type DryRun = { readonly changes: DryRunChange[] } | { readonly error: string };

/** What `docker compose up --dry-run` would do to a resource. */
interface DryRunChange {
	readonly kind: ComposeResourceKind;
	// a container or network name, an image reference
	readonly name: string;
	readonly action: ComposeChangeAction;
}

type ComposeResourceKind = 'container' | 'image' | 'network' | 'volume';

type ComposeChangeAction = 'create' | 'pull' | 'recreate' | 'remove' | 'start';
```

Types above: [`ComposeProject`](#dockercomposeconfig).

Runs `cd /srv/demo && docker compose  --dry-run up -d --remove-orphans --pull never` · read-only · errors: exit code not in 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125

Result on `docker-compose/dry-run.recreate` (stdout and stderr):

```json
{
	"changes": [
		{
			"kind": "container",
			"name": "demo-api-1",
			"action": "recreate"
		},
		{
… (6 more lines)
```

### `dockerComposeExec`

A command in the running container of a service; stdin of `exec` is attached, `-T` only turns off the terminal.

```ts
const outcome = await invoke(ctx, dockerComposeExec, args); // args: ComposeExecArgs → InvokeOutcome<CommandOutput>

/** `docker compose exec -T` in the running container of a service. */
interface ComposeExecArgs extends ComposeProject {
	readonly service: string;
	// the command and its arguments, as argv
	readonly command: readonly string[];
	readonly user?: string;
	// `-e NAME=value`: visible in argv, so no secrets here
	readonly env?: Readonly<Record<string, string>>;
	// read from stdin inside the container before the command: needs `sh` in the image
	readonly secretEnvNames?: readonly string[];
}
```

Types above: [`ComposeProject`](#dockercomposeconfig).

Runs `cd /srv/demo && docker compose  exec -T worker echo hello` · changes the host · errors: exit code ≠ 0, `shell.docker.invalid-env-names` `{ names: string[] }`

### `dockerComposeRestart`

Restarts the containers of the services, every service of the project when `services` is empty; never recreates them.

```ts
const outcome = await invoke(ctx, dockerComposeRestart, args); // args: ComposeServicesArgs → InvokeOutcome<CommandOutput>

interface ComposeServicesArgs extends ComposeProject {
	readonly services: readonly string[];
}
```

Types above: [`ComposeProject`](#dockercomposeconfig).

Runs `cd /srv/demo && docker compose  restart worker` · changes the host · errors: exit code ≠ 0

### `dockerComposeUp`

`up -d --remove-orphans`; the result says whether compose created, recreated or started a container.
`--quiet-pull`: the progress of every layer goes to stderr and would bury the reason of a failure in its error.

```ts
const outcome = await invoke(ctx, dockerComposeUp, args); // args: ComposeUpArgs → InvokeOutcome<boolean>
```

Types above: [`ComposeUpArgs`](#dockercomposedryrun).

Runs `cd /srv/demo && docker compose  up -d --remove-orphans --quiet-pull --pull never` · changes the host · errors: exit code ≠ 0

Result on `docker-compose/up/created` (stdout and stderr):

```json
true
```

### `dockerImageIds`

What every image reference points to now; `null` — no such image on the host.

```ts
const result = await invoke(ctx, dockerImageIds, references); // references: readonly string[] → Map<string, string | null>
```

Runs `docker` ([script](src/commands/docker-compose/docker-compose.ts)) · read-only · errors: exit code ≠ 0, `shell.output.few-fields` `{ line: number; columns: number }`

Result on `docker/image-ids.present-and-missing`:

```json
{
	"redis:7-alpine": "sha256:858f009f9709ce576febc734aa78b8f6d624b82571f9ddb6bda4377c833b3499",
	"alpine:3.22": "sha256:2e0b81d60597f449baa56dc25d355367869d2dca4cd57e866f1e2b52af3eb55f",
	"example/missing:latest": null
}
```

### `dockerRegistryImages`

Registry digest of every image in the project, without pulling (buildx's `imagetools`: one request for
the manifest), next to `RepoDigests` — the digests the local image was pulled with. For a multi-platform image both
are the digest of the index, with the classic image store and with containerd alike.

```ts
const result = await invoke(ctx, dockerRegistryImages, project); // project: ComposeProject → RegistryImage[]

/** An image of a project: the digest of its tag in the registry and the digests it was pulled with. */
interface RegistryImage {
	readonly image: string;
	// empty — the registry didn't answer (no access, no network, no such tag)
	readonly registryDigest: string;
	readonly pulledDigests: readonly string[];
}
```

Types above: [`ComposeProject`](#dockercomposeconfig).

Runs `docker`, `sort` ([script](src/commands/docker-compose/docker-compose.ts)) · read-only · errors: exit code ≠ 0, `shell.output.few-fields` `{ line: number; columns: number }`

Result on `docker/registry-images.current-and-outdated`:

```json
[
	{
		"image": "ghcr.io/example/metrics:v0.60.6",
		"registryDigest": "sha256:5d4e0615e2fa9e175d28e1c3095fb9d80598ced98ca044c81d72b7ce2568d120",
		"pulledDigests": ["sha256:5d4e0615e2fa9e175d28e1c3095fb9d80598ced98ca044c81d72b7ce2568d120"]
	},
	{
		"image": "ghcr.io/example/notes:stable",
… (5 more lines)
```

## dpkg

### `dpkgArchitecture`

The architecture as dpkg names it (`arm64`, `amd64`), as apt repositories use it; `null` without dpkg.

```ts
const result = await invoke(ctx, dpkgArchitecture); // → string | null
```

Runs `dpkg --print-architecture` · read-only · errors: exit code not in 0, 127

Result on `dpkg/architecture.arm64`:

```json
"arm64"
```

## file

### `directoryEnsure`

Creates a directory with its parents, then sets its mode and owner (not recursive).

```ts
const outcome = await invoke(ctx, directoryEnsure, args); // args: DirectoryEnsureOptions → InvokeOutcome<CommandOutput>

interface DirectoryEnsureOptions extends PathAttributeOptions {
	readonly path: string;
}

/** `mode` and `owner` as `chmod` and `chown` take them: `0644`, `deploy:deploy`. */
interface PathAttributeOptions {
	readonly mode?: string;
	readonly owner?: string;
}
```

Runs `mkdir -p /srv/data/backups && chmod 0750 /srv/data/backups && chown www-data /srv/data/backups` · changes the host · errors: exit code ≠ 0

### `directoryState`

Whether a path is a directory, and its attributes; `null` — nothing at the path. A symlink to a directory is one.

```ts
const result = await invoke(ctx, directoryState, path); // path: string → DirectoryState | null

/** A path that should be a directory: whether it is one, and its attributes. */
interface DirectoryState extends PathAttributes {
	// `false` — something else is at the path (a file, a socket)
	readonly isDirectory: boolean;
}

/** A path's mode and owner, as `stat` prints them. */
interface PathAttributes {
	// octal without leading zeros, as `stat -c %a` prints it: `600`
	readonly mode: string;
	readonly owner: string;
	readonly group: string;
}
```

Runs `stat` ([script](src/commands/file/file-state.ts)) · read-only · errors: exit code ≠ 0, `shell.output.missing-field` `{ field: string }`

Result on `directory/state/directory`:

```json
{
	"isDirectory": true,
	"mode": "755",
	"owner": "root",
	"group": "root"
}
```

### `fileHashes`

sha256 of files of a directory, by their relative path. A missing file, or the whole directory, is left out:
the hashes are what is there now. Needs at least one path, without any `sha256sum` would read stdin.

```ts
const result = await invoke(ctx, fileHashes, args); // args: FileHashesOptions → Map<string, string>

interface FileHashesOptions {
	readonly directory: string;
	// relative to `directory`
	readonly paths: readonly string[];
}
```

```sh
[ -d /srv/app ] || exit 0
cd -- /srv/app
sha256sum -- compose.yaml config/app.env 'line\break.txt' no-such.yaml 2>/dev/null
```

read-only · errors: exit code not in 0, 1

Result on `file/hashes.some-missing` (exit 1):

```json
{
	"compose.yaml": "87428fc522803d31065e7bce3cf03fe475096631e5e07bbd7a0fde60c4cf25c7",
	"config/app.env": "0263829989b6fd954f72baaf2fc64bc2e2f01d692d4de72986ea808f6e99813f",
	"line\\break.txt": "a3a5e715f0cc574a73c3f9bebb6bc24f32ffd5b67b387244c2c909da779a1478"
}
```

### `fileNotEmpty`

Whether a file exists and is not empty: a key downloaded in full, not the empty file of a failed download.

```ts
const result = await invoke(ctx, fileNotEmpty, path); // path: string → boolean
```

Runs `test -s /etc/apt/keyrings/docker.asc` · read-only · errors: exit code not in 0, 1

Result on `file/not-empty.key`:

```json
true
```

### `fileReadable`

Whether the user of the command may read the file.

```ts
const result = await invoke(ctx, fileReadable, path); // path: string → boolean
```

Runs `test -r /etc/taskop/app.conf` · read-only · errors: exit code not in 0, 1

Result on `file/readable.token`:

```json
true
```

### `fileRemove`

Removes a file; a missing one is not an error.

```ts
const outcome = await invoke(ctx, fileRemove, path); // path: string → InvokeOutcome<CommandOutput>
```

Runs `rm -f /etc/taskop/.app.conf.taskop-1a2b3c4d` · changes the host · errors: exit code ≠ 0

### `fileReplace`

Moves a file into place in one `rename`; the previous file, if any, is copied to `backup` first.

```ts
const outcome = await invoke(ctx, fileReplace, args); // args: FileReplaceOptions → InvokeOutcome<CommandOutput>

interface FileReplaceOptions {
	// the new content, moved into place
	readonly source: string;
	readonly target: string;
	// a copy of the previous file, only if there was one
	readonly backup?: string;
}
```

Runs `cp`, `mv` ([script](src/commands/file/file-change.ts)) · changes the host · errors: exit code ≠ 0

### `fileState`

A file's hash and attributes; `null` — nothing at the path.
A directory at the path fails the command: `sha256sum` can't read it.

```ts
const result = await invoke(ctx, fileState, path); // path: string → FileState | null

/** A file on the host: the hash of its content and its attributes. */
interface FileState extends PathAttributes {
	readonly sha256: string;
}
```

Types above: [`PathAttributes`](#directorystate).

```sh
[ -e /etc/taskop/app.conf ] || exit 0
sha256="$(sha256sum < /etc/taskop/app.conf | cut -d' ' -f1)"
stat --printf "sha256=$sha256\nmode=%a\nowner=%U\ngroup=%G\n" -- /etc/taskop/app.conf
```

read-only · errors: exit code ≠ 0, `shell.output.missing-field` `{ field: string }`

Result on `file/state.existing`:

```json
{
	"sha256": "f264833730647d675e3643ce36d36ab035694556c66db6773e49ab18f4077ebb",
	"mode": "640",
	"owner": "root",
	"group": "root"
}
```

### `fileWrite`

Writes stdin into a file, then sets its mode and owner. The content goes through stdin: it never appears in argv.

```ts
const outcome = await invoke(ctx, fileWrite, args); // args: FileWriteOptions → InvokeOutcome<CommandOutput>

interface FileWriteOptions extends PathAttributeOptions {
	readonly path: string;
	// creates the missing parent directories
	readonly parents?: boolean;
}
```

Types above: [`PathAttributeOptions`](#directoryensure).

Runs `cat`, `chmod`, `chown` ([script](src/commands/file/file-change.ts)) · changes the host · errors: exit code ≠ 0

### `filesCopy`

A fresh copy of some files of a directory: `to` is recreated, the files keep their relative paths and attributes.

```ts
const outcome = await invoke(ctx, filesCopy, args); // args: FilesCopyOptions → InvokeOutcome<CommandOutput>

interface FilesCopyOptions {
	readonly from: string;
	// recreated empty, then gets the files with their parent directories
	readonly to: string;
	// relative to `from`
	readonly paths: readonly string[];
}
```

Runs `rm`, `mkdir`, `cp` ([script](src/commands/file/file-tree.ts)) · changes the host · errors: exit code ≠ 0

### `filesMove`

Moves files between directories, each on its own, so every replacement is atomic; then `chown` of the given
directories (not recursive: data and unmanaged files keep their owner) and removes `from`.

```ts
const outcome = await invoke(ctx, filesMove, args); // args: FilesMoveOptions → InvokeOutcome<CommandOutput>

interface FilesMoveOptions {
	readonly from: string;
	readonly to: string;
	// relative to both directories
	readonly paths: readonly string[];
	// `chown` of these directories (not recursive), after the move
	readonly owner?: string;
	readonly ownedDirectories?: readonly string[];
}
```

Runs `mkdir`, `dirname`, `mv`, `chown`, `rm` ([script](src/commands/file/file-tree.ts)) · changes the host · errors: exit code ≠ 0

### `pathExists`

Whether anything is at the path: a file, a directory, a dangling symlink is not.

```ts
const result = await invoke(ctx, pathExists, path); // path: string → boolean
```

Runs `test -e /srv/no-such` · read-only · errors: exit code not in 0, 1

Result on `path/exists.missing` (exit 1):

```json
false
```

### `pathRemove`

Removes whatever is at the path, a directory with its content too.

```ts
const outcome = await invoke(ctx, pathRemove, path); // path: string → InvokeOutcome<CommandOutput>
```

Runs `rm -rf -- /srv/old` · changes the host · errors: exit code ≠ 0

## find

### `findListing`

A directory's entries, not recursive; a symlink is never followed, but a `directory` that is a symlink is listed.
A directory `find` can't read gives its error instead. GNU find: three NUL-ended fields per entry — `type size mtime`,
the symlink target, the name — since a name or a target may hold a newline or a tab, never a NUL.

```ts
const result = await invoke(ctx, findListing, directory); // directory: string → DirectoryListing

/** A listing, or the reason `find` could not read the directory (no such directory, no rights). */
type DirectoryListing = { readonly entries: DirectoryEntry[] } | { readonly error: string };

/** An entry of a directory listing. */
interface DirectoryEntry {
	readonly name: string;
	readonly type: DirectoryEntryType;
	readonly size: number;
	readonly modifiedAt: Date;
	// only for a symlink: where it points, as written in it
	readonly target?: string;
}

type DirectoryEntryType = 'directory' | 'file' | 'other' | 'symlink';
```

Runs `find -H /srv/tree -mindepth 1 -maxdepth 1 -printf '%y %s %T@\0%l\0%f\0'` · read-only · errors: exit code not in 0, 1

Result on `find/listing.mixed`:

```json
{
	"entries": [
		{
			"name": "link",
			"type": "symlink",
			"size": 13,
			"modifiedAt": "2026-10-31T16:37:58.616Z",
			"target": "/etc/hostname"
… (10 more lines)
```

## findmnt

### `findmnt`

The filesystem a path is on; `null` without findmnt.

```ts
const result = await invoke(ctx, findmnt, path); // path: string → Mount | null

interface Mount {
	// `/dev/sda1`; a btrfs subvolume keeps its `[/@]`
	readonly source: string;
	// `ext4`, `overlay`
	readonly fsType: string;
	// `rw`, `noatime`, …
	readonly options: readonly string[];
}
```

Runs `findmnt -J -o SOURCE,FSTYPE,OPTIONS --target /` · read-only · errors: exit code not in 0, 1, 127, `shell.output.not-json` `{ line?: number }`, `shell.output.schema` `{ line?: number; errors: string }`, `shell.output.no-filesystem`

Result on `findmnt/overlay`:

```json
{
	"source": "overlay",
	"fsType": "overlay",
	"options": ["rw", "relatime", "lowerdir=/var/lib/desktop-containerd/daemon/io.containerd.snapshotter.v1.overlayfs/snaps…
}
```

## hostname

### `hostname`

The running hostname and the one in `/etc/hostname`: after a change both must be the new one.

```ts
const result = await invoke(ctx, hostname); // → HostnameState

interface HostnameState {
	// of the running kernel
	readonly running: string;
	// of /etc/hostname, which the next boot takes; `null` — no such file
	readonly configured: string | null;
}
```

Runs `hostname; cat /etc/hostname 2>/dev/null || true` · read-only · errors: exit code ≠ 0

Result on `hostname/default`:

```json
{
	"running": "taskop-fixtures",
	"configured": "taskop-fixtures"
}
```

### `hostnamectlSetHostname`

Sets the hostname of the running system and /etc/hostname at once; /etc/hosts is not touched.

```ts
const outcome = await invoke(ctx, hostnamectlSetHostname, name); // name: string → InvokeOutcome<CommandOutput>
```

Runs `hostnamectl set-hostname node-1` · changes the host · errors: exit code ≠ 0

## invoking-user

### `invokingUser`

Account of the user who runs the command; under sudo, of the user who called sudo (`SUDO_USER`),
not root. `null` — the user is not in passwd, or no getent (not glibc).

```ts
const result = await invoke(ctx, invokingUser); // → PasswdEntry | null

/** A line of `/etc/passwd`. */
interface PasswdEntry {
	readonly name: string;
	readonly uid: number;
	readonly gid: number;
	readonly home: string;
	readonly shell: string;
}
```

Runs `getent passwd "${SUDO_USER:-$(id -un)}"` · read-only · errors: exit code not in 0, 2, 127, `shell.output.not-number` `{ field: string }`, `shell.output.passwd-fields` `{ fields: number }`

Result on `invoking-user/deploy`:

```json
{
	"name": "deploy",
	"uid": 1000,
	"gid": 1000,
	"home": "/home/deploy",
	"shell": "/bin/bash"
}
```

## ip

### `ipAddresses`

Interfaces that have an address, in the order `ip` lists them; `null` without iproute2.

```ts
const result = await invoke(ctx, ipAddresses); // → InterfaceAddresses[] | null

/** A network interface and its addresses. */
interface InterfaceAddresses {
	// without the `@if5` of a veth pair
	readonly name: string;
	// without the prefix length, link-local ones included
	readonly ipv4: readonly string[];
	readonly ipv6: readonly string[];
}
```

Runs `ip -o addr show` · read-only · errors: exit code not in 0, 127

Result on `ip/addresses/container-with-docker`:

```json
[
	{
		"name": "lo",
		"ipv4": ["127.0.0.1"],
		"ipv6": ["::1"]
	},
	{
		"name": "eth0",
… (5 more lines)
```

### `ipDefaultRoutes`

IPv4 default routes in the order `ip` lists them: the first one is used; `null` without iproute2.

```ts
const result = await invoke(ctx, ipDefaultRoutes); // → Route[] | null

interface Route {
	readonly interface: string;
	// `null` for a route straight into an interface (`default dev wg0`)
	readonly gateway: string | null;
}
```

Runs `ip route show default` · read-only · errors: exit code not in 0, 127

Result on `ip/default-routes/container`:

```json
[
	{
		"interface": "eth0",
		"gateway": "172.17.0.1"
	}
]
```

## missing-programs

### `missingPrograms`

Asks the host which of the programs are not in PATH and gives the missing ones.
With `become` PATH is the one of sudo, as for every command of the run.

```ts
const result = await invoke(ctx, missingPrograms, names); // names: readonly string[] → string[]
```

Runs `missing programs` ([script](src/commands/missing-programs/missing-programs.ts)) · read-only · errors: exit code ≠ 0, `shell.programs.invalid-names` `{ names: string[] }`

Result on `missing-programs/some-missing`:

```json
["no-such-program-taskop"]
```

## needrestart

### `needrestartKernel`

Whether the running kernel is the newest installed one; `null` without needrestart. Needs root.

```ts
const result = await invoke(ctx, needrestartKernel); // → KernelState | null

interface KernelState {
	readonly status: KernelStatus;
	readonly running: string;
	// the kernel the host would boot; `null` when needrestart couldn't tell
	readonly expected: string | null;
}

/**
 * `NEEDRESTART-KSTA`: `current` — the running kernel is the newest one; `abi-upgrade` — the same version rebuilt;
 * `version-upgrade` — a newer version is installed; `unknown` — needrestart couldn't tell (no kernel image in /boot).
 */
type KernelStatus = 'abi-upgrade' | 'current' | 'unknown' | 'version-upgrade';
```

Runs `needrestart -b -k` · read-only · errors: exit code not in 0, 127

Result on `needrestart/kernel.version-upgrade`:

```json
{
	"status": "version-upgrade",
	"running": "7.0.14-linuxkit",
	"expected": "7.1.2-linuxkit"
}
```

## network

### `tcpConnect`

Whether a TCP port accepts a connection from the host. bash's /dev/tcp needs no extra tools; `timeout` bounds a hanging connect.

```ts
const result = await invoke(ctx, tcpConnect, args); // args: TcpConnectOptions → boolean

interface TcpConnectOptions {
	readonly host: string;
	readonly port: number;
}
```

Runs `timeout 3 bash -c 'exec 3<>/dev/tcp/127.0.0.1/8080'` · read-only · errors: exit code not in 0, 1, 124

Result on `tcp/connect.refused` (exit 1):

```json
false
```

## nproc

### `nproc`

The number of CPUs available to processes; `null` without nproc.

```ts
const result = await invoke(ctx, nproc); // → number | null
```

Runs `nproc` · read-only · errors: exit code not in 0, 127, `shell.output.not-number` `{ field: string }`

Result on `nproc/container`:

```json
10
```

## op

### `opConnectHeartbeat`

Whether the Connect server answers: `/heartbeat` needs no token. `null` — it does, otherwise the error.

```ts
const result = await invoke(ctx, opConnectHeartbeat, url); // url: string → string | null
```

Runs `curl -fsS --max-time 10 http://127.0.0.1:8080/heartbeat > /dev/null` · read-only · needs `curl` · errors: exit code not in 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99

Result on `op/connect-heartbeat.refused` (exit 7):

```json
"exit code 7"
```

### `opInject`

Renders a template of stdin (references only) next to the output and moves it into place only when it differs;
the result says whether it did. `mktemp` creates the file with 0600, so the values are never readable by others,
even for a moment.

```ts
const outcome = await invoke(ctx, opInject, args); // args: OpInjectArgs → InvokeOutcome<boolean>

interface OpInjectArgs {
	readonly auth: OnePasswordAuth;
	readonly output: string;
	readonly mode: string;
	readonly owner?: string;
}

/** How `op` signs in on the host: to a Connect server, or with a service account. The tokens stay in files there. */
type OnePasswordAuth
	= { readonly kind: 'connect'; readonly connect: { readonly url: string; readonly tokenFile: string } }
		| { readonly kind: 'service-account'; readonly serviceAccount: { readonly tokenFile: string } };
```

Runs `cat`, `mktemp`, `op`, `chmod`, `cmp`, `mv` ([script](src/commands/op/op.ts)) · changes the host · errors: exit code ≠ 0

Result on `op/inject.changed`:

```json
true
```

### `opMissingReferences`

The references `op` can't read; the values go to /dev/null and never leave the host.

```ts
const result = await invoke(ctx, opMissingReferences, args); // args: OpMissingReferencesArgs → string[]

interface OpMissingReferencesArgs {
	readonly auth: OnePasswordAuth;
	readonly references: readonly string[];
}
```

Types above: [`OnePasswordAuth`](#opinject).

Runs `cat`, `op` ([script](src/commands/op/op.ts)) · read-only · errors: exit code ≠ 0

Result on `op/missing-references.one-missing`:

```json
["op://Vault/storage/no-such-field"]
```

### `opRead`

One value; its stdout is a secret. Needs `opEnvironment` before it.

```ts
const result = await invoke(ctx, opRead, reference); // reference: string → string
```

Runs `cat`, `op` ([script](src/commands/op/op.ts)) · read-only · stdout is secret: only in the result · errors: exit code ≠ 0

Result on `op/read.text-field`:

```json
"eu-central-1\n"
```

### `opRun`

Runs a command with the variables of an env file resolved by `op run`. The env file is references only, so it may be
part of the script; `printf` is a builtin and starts no process. Built for `remote`: the command is the caller's.

```ts
const outcome = await invoke(ctx, opRun, args); // args: OpRunArgs & { readonly command: RawShell; } → InvokeOutcome<CommandOutput>

interface OpRunArgs {
	readonly auth: OnePasswordAuth;
	// the env file, references only: `NAME=op://vault/item/field` per line
	readonly envFile: string;
}
```

Types above: [`OnePasswordAuth`](#opinject).

Runs `cat`, `op` ([script](src/commands/op/op.ts)) · changes the host · errors: exit code ≠ 0

### `opWhoami`

Whether the service account signs in. `null` — it does, otherwise the error of `op`.

```ts
const result = await invoke(ctx, opWhoami, auth); // auth: OnePasswordAuth → string | null
```

Types above: [`OnePasswordAuth`](#opinject).

```sh
OP_SERVICE_ACCOUNT_TOKEN="$(cat /etc/op/token)"
export OP_SERVICE_ACCOUNT_TOKEN
op whoami > /dev/null
```

read-only · errors: exit code not in 0, 1

Result on `op/whoami.signed-in`:

```json
null
```

## openssl

### `opensslCertificate`

When the TLS certificate on a port expires; `undefined` — no TLS on the port, or no answer in 10 seconds.
`openssl` prints the date as `Jan  1 00:00:00 2027 GMT`, which GNU date on the host turns into unix seconds.

```ts
const result = await invoke(ctx, opensslCertificate, args); // args: CertificateAddress → CertificateExpiry | undefined

interface CertificateAddress {
	readonly port: number;
	// where to connect from the host; '127.0.0.1' by default
	readonly host?: string;
	// SNI; `host` by default
	readonly serverName?: string;
}

interface CertificateExpiry {
	readonly expiresAt: Date;
}
```

Runs `timeout`, `openssl`, `cut`, `date` ([script](src/commands/openssl/openssl-certificate.ts)) · read-only · needs `openssl` · errors: exit code ≠ 0, `shell.output.not-number` `{ field: string }`

Result on `openssl/certificate.valid`:

```json
{
	"expiresAt": "2026-11-30T16:38:03.000Z"
}
```

## os-release

### `osRelease`

`/etc/os-release`: what the system is; `null` without the file. A missing key is an empty string.

```ts
const result = await invoke(ctx, osRelease); // → OsRelease | null

interface OsRelease {
	// `debian`, `ubuntu`
	readonly id: string;
	// `12`, `26.04`
	readonly versionId: string;
	// `bookworm`, `resolute`: the suite of third-party apt repositories
	readonly versionCodename: string;
	// `Debian GNU/Linux 12 (bookworm)`
	readonly prettyName: string;
}
```

Runs `cat /etc/os-release` · read-only · errors: exit code not in 0, 1

Result on `os-release/debian`:

```json
{
	"id": "debian",
	"versionId": "12",
	"versionCodename": "bookworm",
	"prettyName": "Debian GNU/Linux 12 (bookworm)"
}
```

## proc

### `procBootId`

ID of the current kernel boot: a different one means the host has rebooted.

```ts
const result = await invoke(ctx, procBootId); // → string
```

Runs `cat /proc/sys/kernel/random/boot_id` · read-only · errors: exit code ≠ 0, `shell.output.empty-boot-id`

Result on `proc/boot-id.after-reboot`:

```json
"3f6c2d1e-8a47-4b9e-9c25-7d0e41b6a8f3"
```

### `procDeviceTreeModel`

Board model from the device tree: `Raspberry Pi 4 Model B Rev 1.1`; `null` without one (a VPS).

```ts
const result = await invoke(ctx, procDeviceTreeModel); // → string | null
```

Runs `tr -d '\0' < /proc/device-tree/model` · read-only · errors: exit code not in 0, 1

Result on `proc/device-tree-model.raspberry-pi`:

```json
"Raspberry Pi 4 Model B Rev 1.1"
```

### `procLoad`

The load average and the memory available.

```ts
const result = await invoke(ctx, procLoad); // → Load

interface Load {
	// load average over 1, 5 and 15 minutes
	readonly average: {
		readonly one: number;
		readonly five: number;
		readonly fifteen: number;
	};
	readonly memory: {
		readonly totalBytes: number;
		// `MemAvailable`: what can be taken without swapping, the page cache included
		readonly availableBytes: number;
		// 0–100
		readonly availablePercent: number;
	};
}
```

Runs `cat /proc/loadavg && grep -E '^(MemTotal|MemAvailable):' /proc/meminfo` · read-only · errors: exit code ≠ 0, `shell.output.not-number` `{ field: string }`

Result on `proc/load.default`:

```json
{
	"average": {
		"one": 1.65,
		"five": 1.36,
		"fifteen": 1.22
	},
	"memory": {
		"totalBytes": 8319504384,
… (4 more lines)
```

### `procMeminfo`

Host memory and swap, in bytes.

```ts
const result = await invoke(ctx, procMeminfo); // → Meminfo

interface Meminfo {
	readonly totalBytes: number;
	// `MemAvailable`: what can be taken without swapping, the page cache included
	readonly availableBytes: number;
	readonly swapTotalBytes: number;
}
```

Runs `cat /proc/meminfo` · read-only · errors: exit code ≠ 0, `shell.output.not-number` `{ field: string }`

Result on `proc/meminfo.container`:

```json
{
	"totalBytes": 8319504384,
	"availableBytes": 7558635520,
	"swapTotalBytes": 1073737728
}
```

### `procUptime`

How long the host runs. The time of the host comes along: the moment of the boot doesn't depend on the clock of this machine.

```ts
const result = await invoke(ctx, procUptime); // → Uptime

interface Uptime {
	readonly seconds: number;
	// by the clock of the host
	readonly bootedAt: Date;
}
```

Runs `cat /proc/uptime && date +%s` · read-only · errors: exit code ≠ 0, `shell.output.not-number` `{ field: string }`

Result on `proc/uptime.days`:

```json
{
	"seconds": 354520,
	"bootedAt": "2026-10-27T21:20:13.000Z"
}
```

## read-file

### `readFile`

A file's text as it is, the last line break included; `null` — no regular file at the path
(an empty file gives `''`). A file it can't read (no rights) is a failure, not `null`.

```ts
const result = await invoke(ctx, readFile, path); // path: string → string | null
```

Runs `[ -f /run/taskop-reboot-reasons ] || exit 2; cat -- /run/taskop-reboot-reasons` · read-only · errors: exit code not in 0, 2

Result on `read-file/reboot-reasons`:

```json
"sshd config\nconfig.txt: disable-wifi\n"
```

## reboot

### `rebootMark`

Marks the host for a reboot the way packages do; a `reason` is appended to the reasons.

```ts
const outcome = await invoke(ctx, rebootMark, args); // args: RebootMarkArgs → InvokeOutcome<CommandOutput>

/**
 * Debian's reboot-required mark and, with a `reason`, a line for it in `reasonsPath`: the caller's file, next to the
 * mark, so that it goes away with the reboot too.
 */
interface RebootMarkArgs {
	readonly reasonsPath: string;
	readonly reason?: string;
}
```

Runs `touch /run/reboot-required && printf '%s\n' 'docker daemon.json' >> /run/taskop-reboot-reasons` · changes the host · errors: exit code ≠ 0

### `rebootMarked`

Whether the host is marked for a reboot; with a `reason` — for this reason. Packages create the mark without our
reasons file, so a missing file is «not marked», not the code 2 of `grep`.

```ts
const result = await invoke(ctx, rebootMarked, args); // args: RebootMarkArgs → boolean
```

Types above: [`RebootMarkArgs`](#rebootmark).

Runs `grep` ([script](src/commands/reboot/reboot-mark.ts)) · read-only · errors: exit code not in 0, 1

Result on `reboot/marked.with-reason`:

```json
true
```

### `rebootRequiredFile`

Debian's reboot-required mark and the packages that set it.

```ts
const result = await invoke(ctx, rebootRequiredFile); // → RebootRequiredFile

interface RebootRequiredFile {
	readonly required: boolean;
	// from `/run/reboot-required.pkgs`, without repeats
	readonly packages: readonly string[];
}
```

```sh
if [ -e /run/reboot-required ]; then echo required; else echo not-required; fi
if [ -r /run/reboot-required.pkgs ]; then cat /run/reboot-required.pkgs; fi
```

read-only · errors: exit code ≠ 0, `shell.output.no-reboot-mark`

Result on `reboot/required-file/required`:

```json
{
	"required": true,
	"packages": ["linux-image-arm64", "libc6"]
}
```

### `systemdRunReboot`

Reboots in two seconds, by a timer of systemd: the command returns before ssh is cut, so it is not a failure.

```ts
const outcome = await invoke(ctx, systemdRunReboot); // → InvokeOutcome<CommandOutput>
```

Runs `systemd-run --on-active=2 systemctl reboot` · changes the host · errors: exit code ≠ 0

## ss

### `ss`

TCP sockets in LISTEN.

```ts
const result = await invoke(ctx, ss); // → ListeningSocket[]

/** A TCP socket in LISTEN. */
interface ListeningSocket {
	// without brackets and the interface: '0.0.0.0', '::', '127.0.0.53', '*'
	readonly address: string;
	readonly port: number;
}
```

Runs `ss -H -ltn` · read-only · needs `ss` · errors: exit code ≠ 0, `shell.output.few-fields` `{ line: number; columns: number }`, `shell.output.missing-port` `{ line: number }`

Result on `ss/all-interfaces`:

```json
[
	{
		"address": "0.0.0.0",
		"port": 10100
	},
	{
		"address": "0.0.0.0",
		"port": 22
… (3 more lines)
```

## sysctl

### `sysctlSystem`

Re-reads every file in the sysctl directories, in the same order as at boot.

```ts
const outcome = await invoke(ctx, sysctlSystem); // → InvokeOutcome<CommandOutput>
```

Runs `sysctl --system` · changes the host · errors: exit code ≠ 0

## systemctl

### `systemctl`

Changes units: `enable`, `start`, `mask`, … in the given order, the first failed one stops the rest.
`now` — `enable`, `disable` and `mask` also start or stop the unit.

```ts
const outcome = await invoke(ctx, systemctl, actions); // actions: readonly SystemctlAction[] → InvokeOutcome<CommandOutput>

interface SystemctlAction {
	readonly verb: SystemctlVerb;
	readonly unit: string;
	// `--now`: `enable` also starts the unit, `disable` and `mask` stop it
	readonly now?: boolean;
}

/** What `systemctl` does to a unit. */
type SystemctlVerb = 'disable' | 'enable' | 'mask' | 'restart' | 'start' | 'stop' | 'unmask';
```

Runs `systemctl enable ufw && systemctl start ufw` · changes the host · errors: exit code ≠ 0

### `systemctlFailed`

Names of the units in the `failed` state: `zabbix-agent.service`.

```ts
const result = await invoke(ctx, systemctlFailed); // → string[]
```

Runs `systemctl --failed --no-legend --plain` · read-only · errors: exit code ≠ 0, `shell.output.few-fields` `{ line: number; columns: number }`

Result on `systemctl/failed.one-failed`:

```json
["broken.service"]
```

### `systemctlShow`

Unit states, in the order of the names. An unknown unit is not an error: systemd gives it a block too,
`inactive` without a unit file (`none`). Without systemd on the host the command fails.

```ts
const result = await invoke(ctx, systemctlShow, ['ssh', 'cron', 'no-such-unit']); // → UnitState[]

interface UnitState {
	// as it was asked for: `docker`, not `docker.service`
	readonly name: string;
	// `docker.service`
	readonly id: string;
	readonly unitFileState: UnitFileState;
	readonly activeState: UnitActiveState;
	// depends on the type of the unit (`running`, `exited`, `listening`, `mounted`, …): to show, not to compare
	readonly subState: string;
}

/**
 * `UnitFileState`, as `systemctl is-enabled` prints it; `none` — no unit file (an unknown unit),
 * `unknown` — a value of a newer systemd.
 */
type UnitFileState
	= | 'alias'
		| 'bad'
		| 'disabled'
		| 'enabled'
		| 'enabled-runtime'
		| 'generated'
		| 'indirect'
		| 'linked'
		| 'linked-runtime'
		| 'masked'
		| 'masked-runtime'
		| 'none'
		| 'static'
		| 'transient'
		| 'unknown';

/** `ActiveState` of a unit, as `systemctl is-active` prints it; `unknown` — a value of a newer systemd. */
type UnitActiveState
	= | 'activating'
		| 'active'
		| 'deactivating'
		| 'failed'
		| 'inactive'
		| 'maintenance'
		| 'refreshing'
		| 'reloading'
		| 'unknown';
```

Runs `systemctl show -p Id,UnitFileState,ActiveState,SubState -- ssh cron no-such-unit` · read-only · errors: exit code ≠ 0, `shell.output.unit-blocks` `{ blocks: number; units: number }`

Result on `systemctl/show/units-mixed`:

```json
[
	{
		"name": "ssh",
		"id": "ssh.service",
		"unitFileState": "enabled",
		"activeState": "active",
		"subState": "running"
	},
… (9 more lines)
```

### `systemctlSystemRunning`

System state once booting has finished (`--wait`): `degraded` — up, but a unit failed.

```ts
const result = await invoke(ctx, systemctlSystemRunning); // → SystemState

/** What `systemctl is-system-running` reports; `unknown` — a value of a newer systemd, or no answer. */
type SystemState = 'degraded' | 'initializing' | 'maintenance' | 'offline' | 'running' | 'starting' | 'stopping' | 'unknown';
```

Runs `systemctl is-system-running --wait` · read-only · errors: exit code not in 0, 1

Result on `systemctl/system-running.degraded` (exit 1):

```json
"degraded"
```

## systemd-detect-virt

### `systemdDetectVirt`

The virtualization the host runs in: `kvm`, `docker`, …, `none` on bare metal (with code 1). An open list of systemd:
to show, not to compare. `null` — no systemd-detect-virt.

```ts
const result = await invoke(ctx, systemdDetectVirt); // → string | null
```

Runs `systemd-detect-virt` · read-only · errors: exit code not in 0, 1, 127

Result on `systemd-detect-virt/docker`:

```json
"docker"
```

## timedatectl

### `timedatectlSetNtp`

Turns the time synchronization of systemd-timesyncd on or off.

```ts
const outcome = await invoke(ctx, timedatectlSetNtp, enabled); // enabled: boolean → InvokeOutcome<CommandOutput>
```

Runs `timedatectl set-ntp true` · changes the host · errors: exit code ≠ 0

### `timedatectlSetTimezone`

Sets the time zone of the host: `Europe/Berlin`, `Etc/UTC`.

```ts
const outcome = await invoke(ctx, timedatectlSetTimezone, timezone); // timezone: string → InvokeOutcome<CommandOutput>
```

Runs `timedatectl set-timezone Europe/Berlin` · changes the host · errors: exit code ≠ 0

### `timedatectlShow`

The time zone and NTP; `null` without timedatectl or systemd-timedated (a container without systemd).

```ts
const result = await invoke(ctx, timedatectlShow); // → TimeSettings | null

interface TimeSettings {
	// `Etc/UTC`, `Europe/Berlin`
	readonly timezone: string;
	// time synchronization is on
	readonly ntp: boolean;
	// the clock is synchronized now
	readonly ntpSynchronized: boolean;
}
```

Runs `timedatectl show` · read-only · errors: exit code not in 0, 1, 127

Result on `timedatectl/show.container`:

```json
{
	"timezone": "Etc/UTC",
	"ntp": false,
	"ntpSynchronized": false
}
```

## ufw

### `ufwAllow`

Adds an `allow` rule; its arguments are those `ufw show added` prints after `ufw allow`.

```ts
const outcome = await invoke(ctx, ufwAllow, ruleArguments); // ruleArguments: readonly string[] → InvokeOutcome<CommandOutput>
```

Runs `ufw allow 2222/tcp` · changes the host · errors: exit code ≠ 0

### `ufwDefault`

Sets the default policy of one direction: `ufw default deny incoming`.

```ts
const outcome = await invoke(ctx, ufwDefault, args); // args: UfwDefaultOptions → InvokeOutcome<CommandOutput>

interface UfwDefaultOptions {
	readonly policy: UfwPolicy;
	readonly direction: UfwDirection;
}

type UfwPolicy = 'allow' | 'deny' | 'reject';

type UfwDirection = 'incoming' | 'outgoing';
```

Runs `ufw default deny incoming` · changes the host · errors: exit code ≠ 0

### `ufwDefaults`

The default incoming and outgoing policies; without ufw (no `/etc/default/ufw`) — none.

```ts
const result = await invoke(ctx, ufwDefaults); // → Readonly<Partial<Record<UfwDirection, UfwPolicy>>>
```

Types above: [`UfwDirection`](#ufwdefault), [`UfwPolicy`](#ufwdefault).

Runs `grep -E '^DEFAULT_(INPUT|OUTPUT)_POLICY=' /etc/default/ufw` · read-only · errors: exit code not in 0, 1, 2

Result on `ufw/defaults.default`:

```json
{
	"incoming": "deny",
	"outgoing": "allow"
}
```

### `ufwDelete`

Deletes a rule; its arguments are those `ufw show added` prints after `ufw`.

```ts
const outcome = await invoke(ctx, ufwDelete, ruleArguments); // ruleArguments: readonly string[] → InvokeOutcome<CommandOutput>
```

Runs `ufw delete allow 2222/tcp` · changes the host · errors: exit code ≠ 0

### `ufwEnable`

`--force`: without it ufw asks whether the ssh connection may be dropped.

```ts
const outcome = await invoke(ctx, ufwEnable); // → InvokeOutcome<CommandOutput>
```

Runs `ufw --force enable` · changes the host · errors: exit code ≠ 0

### `ufwShowAdded`

The rules ufw keeps, also while it is inactive: each as the `ufw …` line that would add it.
Only `allow` by port (and source) is understood; any other rule is `unmanaged`.

```ts
const result = await invoke(ctx, ufwShowAdded); // → AddedRules

interface AddedRules {
	readonly rules: readonly AddedRule[];
	// every other rule line (`deny`, `limit`, app profiles, interfaces, comments), kept as printed
	readonly unmanaged: readonly string[];
}

/** An `allow` rule of `ufw show added` in a form `ufwShowAdded` understands. */
interface AddedRule {
	// as printed after `ufw`: `ufw delete <these>` deletes exactly this rule
	readonly arguments: readonly string[];
	readonly port: string;
	readonly proto?: UfwProtocol;
	// undefined — anywhere
	readonly from?: string;
}

type UfwProtocol = 'tcp' | 'udp';
```

Runs `ufw show added` · read-only · errors: exit code ≠ 0

Result on `ufw/show-added/allow-rules`:

```json
{
	"rules": [
		{
			"port": "2222",
			"proto": "tcp",
			"arguments": ["allow", "2222/tcp"]
		},
		{
… (8 more lines)
```

### `ufwStatus`

Whether ufw filters now; `false` also without ufw, or without the rights to ask.

```ts
const result = await invoke(ctx, ufwStatus); // → boolean
```

Runs `ufw status` · read-only · errors: exit code not in 0, 1, 127

Result on `ufw/status/active-with-v6`:

```json
true
```

## uname

### `uname`

The machine's hostname, kernel and architecture; uname prints them in this order whatever the flags.

```ts
const result = await invoke(ctx, uname); // → Uname

/** What `uname` says about the host. */
interface Uname {
	// the hostname the kernel knows, as `hostname` prints it
	readonly nodename: string;
	// `6.8.0-45-generic`
	readonly kernelRelease: string;
	// `aarch64`, `x86_64`: the architecture of the kernel, not the name of dpkg
	readonly machine: string;
}
```

Runs `uname -nrm` · read-only · errors: exit code ≠ 0, `shell.output.uname-fields`

Result on `uname/container`:

```json
{
	"nodename": "taskop-fixtures",
	"kernelRelease": "7.0.14-linuxkit",
	"machine": "aarch64"
}
```

## user

### `userState`

A user's account and groups; `null` — no such user.

```ts
const result = await invoke(ctx, userState, name); // name: string → UserAccount | null

/** A user with its groups. */
interface UserAccount extends PasswdEntry {
	readonly primaryGroup: string;
	// the supplementary ones, without the primary group
	readonly groups: readonly string[];
}

/** A line of `/etc/passwd`. */
interface PasswdEntry {
	readonly name: string;
	readonly uid: number;
	readonly gid: number;
	readonly home: string;
	readonly shell: string;
}
```

Runs `getent`, `id` ([script](src/commands/user/user.ts)) · read-only · errors: exit code ≠ 0, `shell.output.not-number` `{ field: string }`, `shell.output.passwd-fields` `{ fields: number }`, `shell.output.no-passwd-or-group`

Result on `user/state/existing`:

```json
{
	"name": "deploy",
	"uid": 1000,
	"gid": 1001,
	"home": "/home/deploy",
	"shell": "/bin/bash",
	"primaryGroup": "deploy",
	"groups": ["sudo", "docker"]
… (1 more lines)
```

### `useradd`

Creates a user with its home directory.

```ts
const outcome = await invoke(ctx, useradd, args); // args: UseraddOptions → InvokeOutcome<CommandOutput>

interface UseraddOptions {
	readonly name: string;
	readonly shell?: string;
	// supplementary
	readonly groups?: readonly string[];
}
```

Runs `useradd --create-home --shell /bin/bash --groups docker app` · changes the host · errors: exit code ≠ 0

### `usermod`

Changes a user: `groups` replaces every supplementary group, an empty list removes them all.

```ts
const outcome = await invoke(ctx, usermod, args); // args: UsermodOptions → InvokeOutcome<CommandOutput>

interface UsermodOptions {
	readonly name: string;
	readonly shell?: string;
	// supplementary, instead of the current ones
	readonly groups?: readonly string[];
}
```

Runs `usermod --groups sudo,docker --shell /bin/bash deploy` · changes the host · errors: exit code ≠ 0
