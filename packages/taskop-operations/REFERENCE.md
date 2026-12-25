# `taskop-operations` operations

Generated from the code by `src/reference/reference.test.ts`; do not edit it by hand. Describe a method in the JSDoc
of its `*Api` interface (and `@example` where the usage is not obvious), then run `vitest -u` in the package: the test
fails while this file differs from the code. Every `@example` is type-checked against the package.

An operation is a `defineOperation` of `taskop-core`: a task calls it with its context and calls a method of what it
gives — `await apt(ctx).packages(['curl'])`. Methods that change the host are steps: they return a `StepResult`
(`changed` or `ok`), and `--check` only reports what they would change. Secret sources (`createEnvSecrets`,
`createOnePassword`) are created once in the config and give keys to tasks.

Under every method: the call, the package's own types it takes and gives (a type shown earlier in the operation is a
link), and the codes it throws itself, as `TaskopError`s with their details: an `OperationError`, or a class of its own
(`WaitTimeoutError`). Any method may also fail with errors of the commands it runs: `CommandFailedError` and
`MissingProgramsError` of `taskop-core`, `OutputFormatError` of `taskop-shell`; those packages describe them
and the types of theirs the signatures use.

## Contents

- [apt](#apt): [`packages`](#aptctxpackages), [`update`](#aptctxupdate), [`upgrade`](#aptctxupgrade), [`repository`](#aptctxrepository)
- [archive](#archive): [`download`](#archivectxdownload)
- [docker](#docker): [`ps`](#dockerctxps), [`publishedPorts`](#dockerctxpublishedports), [`inspect`](#dockerctxinspect), [`compose`](#dockerctxcompose), [`composePlan`](#dockerctxcomposeplan), [`restart`](#dockerctxrestart), [`composeConfig`](#dockerctxcomposeconfig), [`run`](#dockerctxrun), [`exec`](#dockerctxexec), [`login`](#dockerctxlogin)
- [env-secrets](#env-secrets): [`envSecrets.key`](#envsecretskey)
- [file](#file): [`content`](#filectxcontent), [`line`](#filectxline), [`block`](#filectxblock), [`directory`](#filectxdirectory), [`removed`](#filectxremoved), [`rsync`](#filectxrsync), [`tree`](#filectxtree), [`pick`](#filectxpick)
- [hostname](#hostname): [`set`](#hostnamectxset)
- [one-password](#one-password): [`localOnePassword.key`](#localonepasswordkey), [`localOnePassword.template`](#localonepasswordtemplate), [`localOnePassword.templates`](#localonepasswordtemplates), [`localOnePassword(ctx).render`](#localonepasswordctxrender), [`remoteOnePassword.key`](#remoteonepasswordkey), [`remoteOnePassword.template`](#remoteonepasswordtemplate), [`remoteOnePassword.templates`](#remoteonepasswordtemplates), [`remoteOnePassword(ctx).inject`](#remoteonepasswordctxinject), [`remoteOnePassword(ctx).run`](#remoteonepasswordctxrun)
- [probe](#probe): [`ports`](#probectxports), [`units`](#probectxunits), [`failedUnits`](#probectxfailedunits), [`disk`](#probectxdisk), [`uptime`](#probectxuptime), [`load`](#probectxload), [`certificate`](#probectxcertificate)
- [sysctl](#sysctl): [`set`](#sysctlctxset)
- [systemd](#systemd): [`status`](#systemdctxstatus), [`service`](#systemdctxservice), [`restart`](#systemdctxrestart)
- [timezone](#timezone): [`set`](#timezonectxset)
- [ufw](#ufw): [`allow`](#ufwctxallow), [`rules`](#ufwctxrules), [`enable`](#ufwctxenable), [`isActive`](#ufwctxisactive), [`drift`](#ufwctxdrift)
- [user](#user): [`ensure`](#userctxensure)
- [wait](#wait): [`until`](#waitctxuntil), [`port`](#waitctxport), [`http`](#waitctxhttp)

## apt

```ts
apt(ctx: ChangeContext): AptApi
```

Packages and repositories of apt: Debian and Ubuntu hosts.

### `apt(ctx).packages`

Installs only the packages that are missing (`dpkg-query`), all of them in one `apt-get install`.

```ts
await apt(ctx).packages(names: readonly string[]): Promise<StepResult>
```

Errors: none of its own.

Example:

```ts
await apt(ctx).packages(['curl', 'ufw']);
```

### `apt(ctx).update`

`apt-get update` unless the last successful one is newer than `cacheValidTime`.

```ts
await apt(ctx).update(options?: AptUpdateOptions): Promise<StepResult>

interface AptUpdateOptions {
	// a newer successful `apt-get update` is fresh enough: '1h' by default, `0` — always update
	readonly cacheValidTime?: Duration;
}
```

Errors: none of its own.

### `apt(ctx).upgrade`

Updates the lists first (with the default `cacheValidTime`); `changed` only when packages were upgraded.

```ts
await apt(ctx).upgrade(options?: AptUpgradeOptions): Promise<StepResult>

interface AptUpgradeOptions {
	// `dist-upgrade`: may install and remove packages to follow changed dependencies (new kernels do)
	readonly full?: boolean;
}
```

Errors: none of its own.

### `apt(ctx).repository`

A third-party repository: its key in `/etc/apt/keyrings` and a deb822 `.sources` file. The lists are updated right
away when the key or the source changed, so the packages of the repository can be installed next.

```ts
await apt(ctx).repository(options: AptRepositoryOptions): Promise<StepResult>

interface AptRepositoryOptions {
	// file names: `/etc/apt/keyrings/<name>.asc` and `/etc/apt/sources.list.d/<name>.sources`
	readonly name: string;
	// an ASCII-armored key; it is downloaded once and not compared with the server afterwards
	readonly keyUrl: string;
	readonly source: AptRepositorySource;
}

interface AptRepositorySource {
	readonly uris: string;
	readonly suites: string;
	readonly components: string;
	// e.g. 'arm64' from `facts(ctx).arch`; all architectures of the host when absent
	readonly architectures?: string;
}
```

Errors: `operations.apt.invalid-repository-name` `{ name: string; pattern: string }`.

Example:

```ts
const { os, arch } = await facts(ctx);

await apt(ctx).repository({
	name: 'docker',
	keyUrl: `https://download.docker.com/linux/${os.id}/gpg`,
	source: {
		uris: `https://download.docker.com/linux/${os.id}`,
		suites: os.versionCodename,
		components: 'stable',
		architectures: arch,
	},
});
await apt(ctx).packages(['docker-ce']);
```

## archive

```ts
archive(ctx: ChangeContext): ArchiveApi
```

Archives of the host's files downloaded to the machine running `taskop`: backups.

### `archive(ctx).download`

Downloads a file or a directory of the host as a gzipped tar into `localPath`; the archive is checked with `tar`
before it replaces the file. Always `changed`; in `--check` only the size (and `hashContent`) is read.

```ts
await archive(ctx).download(options: ArchiveDownloadOptions): Promise<ArchiveDownloadResult>

interface ArchiveDownloadOptions {
	readonly path: string;
	readonly localPath: string;
	readonly exclude?: readonly string[];
	// before the download, one more full read of `path` on the host: the sha256 of its files (`contentHashCommand`)
	readonly hashContent?: boolean;
}

interface ArchiveDownloadResult extends StepResult {
	// of the archive; absent in `--check`
	readonly bytes?: number;
	readonly sha256?: string;
	// of the files on the host, with `hashContent`; also in `--check`
	readonly content?: { readonly sha256: string; readonly files: number };
}
```

Errors: none of its own.

Example:

```ts
const { bytes, sha256 } = await archive(ctx).download({ path: '/srv/app/data', localPath: 'backups/app-data.tar.gz' });
```

## docker

```ts
docker(ctx: ChangeContext): DockerApi
```

Docker and compose on the host: projects, one-off containers, registries and the state of containers.

```ts
composeEnvFile(values: Readonly<Record<string, string>>): string

type DockerEnvOwner = 'composeEnvFile' | 'docker compose exec' | 'docker run';
```

Builds an env file for compose, `NAME='value'` per line: compose takes a single-quoted value as is — no `${…}`
interpolation, escapes or `#` comments. A value with a `'` or a line break is an error that names only the variable:
the values are often secrets.

Errors:

- `operations.docker.invalid-env-names` `{ owner: DockerEnvOwner; names: string[] }`
- `operations.docker.unquotable-env-values` `{ names: string[] }` — the names of the variables only: the values are often secrets

Example:

```ts
await file(ctx).content({ path: '/srv/app/.env', content: composeEnvFile({ APP_HOST: 'app.example.com' }), mode: '0600' });
```

### `docker(ctx).ps`

Running containers; read-only.

```ts
await docker(ctx).ps(options?: DockerReadOptions): Promise<readonly DockerContainer[]>

type DockerReadOptions = Pick<CommandOptions, 'quiet'>;
```

Errors: none of its own.

### `docker(ctx).publishedPorts`

Host ports of running containers; read-only. With `userland-proxy: false` they go through iptables only
and `ss -ltn` doesn't show them.

```ts
await docker(ctx).publishedPorts(options?: DockerReadOptions): Promise<readonly DockerPublishedPort[]>
```

Types above: [`DockerReadOptions`](#dockerctxps).

Errors: none of its own.

### `docker(ctx).inspect`

Read-only; containers that don't exist are left out instead of failing.

```ts
await docker(ctx).inspect(names: readonly string[], options?: DockerReadOptions): Promise<readonly DockerContainerState[]>
```

Types above: [`DockerReadOptions`](#dockerctxps).

Errors: none of its own.

### `docker(ctx).compose`

`docker compose up` after a dry run: nothing planned is `ok` without `up`, otherwise the plan is logged with reasons.
`pull: 'always'` also recreates services whose image in the registry is newer than the pulled one.
`changed` only if compose created, recreated or started a container.
In check mode the plan is made from the compose files already on the host: files that an earlier step of the same
run would write are not there yet. Upload them first (a separate run of that task) to see the real plan.

```ts
await docker(ctx).compose(options: ComposeUpOptions): Promise<ComposeUpResult>

interface ComposeUpOptions extends ComposeProject {
	readonly services?: readonly string[];
	readonly pull?: ComposePull;
	// `--wait`: fails unless every service is running (healthy, if it has a healthcheck); a duration is `--wait-timeout`
	readonly wait?: boolean | Duration;
}

interface ComposeUpResult extends StepResult {
	// from the dry run before `up`; `undefined` — the dry run failed (e.g. the project is not uploaded yet in `--check`)
	readonly planned?: readonly ComposePlannedChange[];
}

interface ComposePlannedChange {
	readonly kind: ComposeResourceKind;
	// a container or network name, an image reference
	readonly name: string;
	readonly action: ComposeChangeAction;
	// only for `recreate`; empty — neither differs (e.g. a dependency is recreated)
	readonly reasons: readonly ComposeChangeReason[];
	// a container: its compose service, e.g. for a restart of the services `up` hasn't just (re)started
	readonly service?: string;
}

type ComposeChangeReason = 'config' | 'image' | 'registry';
```

Errors: none of its own.

Example:

```ts
await docker(ctx).compose({ projectDirectory: '/srv/app', pull: 'always', wait: '2m' });
```

### `docker(ctx).composePlan`

Read-only: what `compose` would do, with the reasons of every recreate; made from the files on the host.

```ts
await docker(ctx).composePlan(options: ComposeUpOptions): Promise<ComposePlannedChange[]>
```

Types above: [`ComposeUpOptions`](#dockerctxcompose), [`ComposePlannedChange`](#dockerctxcompose).

Errors: `operations.docker.compose-plan-failed` `{ projectDirectory: string; detail: string }`.

### `docker(ctx).restart`

`docker compose restart` of the services; always `changed`.

```ts
await docker(ctx).restart(options: ComposeRestartOptions): Promise<StepResult>

interface ComposeRestartOptions extends ComposeProject {
	readonly services: readonly string[];
}
```

Errors: none of its own.

### `docker(ctx).composeConfig`

`docker compose config -q`: read-only, e.g. `validate` of `file.tree`.

```ts
await docker(ctx).composeConfig(options: ComposeProject): Promise<ExecResult>
```

Errors: none of its own.

### `docker(ctx).run`

`docker run --rm`: a one-off container with a command, on the host or, with `local`, in docker of the machine
running `taskop`. `secretEnv` goes through stdin, never into argv.

```ts
await docker(ctx).run(options: DockerRunOptions): Promise<ExecResult>

interface DockerRunOptions
	extends Omit<DockerRunContainer, 'interactive'>,
	Pick<CommandOptions, 'ignoreErrors' | 'input' | 'nothrow' | 'quiet' | 'readOnly' | 'secretStdout' | 'timeout'> {
	// in docker of the machine running `taskop`, not on the host of the task; relative volume sources are
	// relative to the directory of taskop.config.ts, like `localPath`
	readonly local?: boolean;
}

interface DockerRunContainer {
	readonly image: string;
	// without it — the CMD of the image
	readonly command?: readonly string[];
	readonly volumes?: readonly DockerVolume[];
	// `-e NAME=value`: visible in argv, so no secrets here
	readonly env?: Readonly<Record<string, string>>;
	// read from stdin inside the container: needs `sh` in the image
	readonly secretEnv?: Readonly<Record<string, string>>;
	// `-i`: the container reads stdin
	readonly interactive?: boolean;
}

interface DockerVolume {
	readonly source: string;
	readonly target: string;
	readonly readOnly?: boolean;
}

type Empty = Record<string, never>;
```

Types above: [`DockerEnvOwner`](#docker).

Errors:

- `operations.docker.invalid-env-names` `{ owner: DockerEnvOwner; names: string[] }`
- `operations.docker.secret-env-without-command` no details
- `operations.docker.multiline-secret-env` no details
- `operations.docker.local-not-running` no details

Example:

```ts
await docker(ctx).run({
	image: 'alpine:3',
	command: ['tar', '-czf', '/backup/data.tar.gz', '-C', '/data', '.'],
	volumes: [{ source: '/srv/app/data', target: '/data', readOnly: true }, { source: '/srv/backups', target: '/backup' }],
});
```

### `docker(ctx).exec`

A command in the running container of a compose service; `changed` unless `readOnly`.

```ts
await docker(ctx).exec(options: ComposeExecOptions): Promise<ExecResult>

type ComposeExecOptions = ComposeExecContainer
	& Pick<CommandOptions, 'ignoreErrors' | 'input' | 'nothrow' | 'quiet' | 'readOnly' | 'secretStdout' | 'timeout'>;

interface ComposeExecContainer extends ComposeProject {
	readonly service: string;
	readonly command: readonly string[];
	readonly user?: string;
	// `-e NAME=value`: visible in argv, so no secrets here
	readonly env?: Readonly<Record<string, string>>;
	// read from stdin inside the container: needs `sh` in the image
	readonly secretEnv?: Readonly<Record<string, string>>;
}
```

Types above: [`DockerEnvOwner`](#docker), [`Empty`](#dockerctxrun).

Errors:

- `operations.docker.invalid-env-names` `{ owner: DockerEnvOwner; names: string[] }`
- `operations.docker.empty-exec-command` `{ service: string }`
- `operations.docker.multiline-secret-env` no details

Example:

```ts
await docker(ctx).exec({ projectDirectory: '/srv/app', service: 'api', command: ['npm', 'run', 'migrate'] });
```

### `docker(ctx).login`

`docker login --password-stdin`; `ok` when the stored credentials of the registry are already these.

```ts
await docker(ctx).login(options: DockerLoginOptions): Promise<StepResult>

interface DockerLoginOptions {
	// e.g. 'registry.example.com'
	readonly registry: string;
	// both go through stdin, never as arguments
	readonly username: string;
	readonly password: SecretValue;
}
```

Types above: [`Empty`](#dockerctxrun).

Errors: `operations.docker.multiline-login-user` no details.

## env-secrets

```ts
createEnvSecrets(options: EnvSecretsOptions): EnvSecrets

interface EnvSecretsOptions {
	name: string;
	// `process.env` by default
	env?: Readonly<Record<string, string | undefined>>;
}
```

Secrets from environment variables; the first read loads and checks every declared key at once. Put it into
`preflight` of the config to check them before the first task.

`envSecrets` below is what `createEnvSecrets` returns (`EnvSecrets`). A secret source of environment variables of the machine running `taskop`; a preflight check of the run as well. Extends `PreflightCheck`.

### `envSecrets.key`

Declares a key for an environment variable in the config, before the run. The first read loads all declared
variables at once, and if any is missing, they all fail together.

```ts
envSecrets.key(variableName: string): LocalSecretKey
```

Errors:

- `operations.env-secrets.missing` `{ name: string; variables: string[] }`
- `operations.env-secrets.declared-late` `{ name: string; variable: string }`

Example:

```ts
export const envSecrets = createEnvSecrets({ name: 'env' });
export const registryToken = envSecrets.key('REGISTRY_TOKEN');

// in a task
await docker(ctx).login({ registry: 'registry.example.com', username: 'deploy', password: await registryToken.read(ctx) });
```

## file

```ts
file(ctx: ChangeContext): FileApi
```

Files and directories of the host: content, lines and blocks, whole trees, rsync, and a path chosen interactively.

### `file(ctx).content`

A file with exactly this content, and the mode and owner when given: compared by sha256, written to a temporary
file, checked by `validate` and moved into place, so a failure keeps the original as it was; `--diff` shows the change.

```ts
await file(ctx).content(options: FileContentOptions): Promise<StepResult>

interface FileContentOptions {
	readonly path: string;
	readonly content: Buffer | string;
	// e.g. '0600'
	readonly mode?: string;
	// 'root' or 'root:root'
	readonly owner?: string;
	// receives the path of the written temporary file; failing keeps the original untouched
	readonly validate?: (temporaryPath: string) => Promise<unknown>;
	// keep the previous version as `<path>.<timestamp>.bak`
	readonly backup?: boolean;
}
```

Errors: none of its own.

Example:

```ts
await file(ctx).content({
	path: '/etc/nginx/conf.d/app.conf',
	content: nginxConfig,
	mode: '0644',
	validate: async (temporaryPath) => remote(ctx, { readOnly: true })`nginx -t -c ${temporaryPath}`,
});
```

### `file(ctx).line`

One line of an existing file, like `lineinfile` of Ansible; the mode and owner of the file are kept.

```ts
await file(ctx).line(options: FileLineOptions): Promise<StepResult>

interface FileLineOptions {
	readonly path: string;
	readonly line: string;
	// `present`: replaces the last matching line, appends `line` when none matches; `absent`: removes every match.
	// Without `match` the line itself is looked for.
	readonly match?: RegExp;
	// 'present' by default
	readonly state?: FileLineState;
}

type FileLineState = 'absent' | 'present';

type FileEditOperation = 'file.block' | 'file.line';
```

Errors: `operations.file.not-found` `{ path: string; operation: FileEditOperation }`.

Example:

```ts
await file(ctx).line({ path: '/etc/ssh/sshd_config', match: /^#?PasswordAuthentication\s/, line: 'PasswordAuthentication no' });
```

### `file(ctx).block`

A block of an existing file between `# BEGIN taskop: <name>` and `# END taskop: <name>`, like `blockinfile` of Ansible.

```ts
await file(ctx).block(options: FileBlockOptions): Promise<StepResult>

interface FileBlockOptions {
	readonly path: string;
	// unique within the file: blocks with different names live side by side
	readonly name: string;
	// lines between the markers; ignored for `absent`
	readonly content?: string;
	// comment prefix of the markers, '#' by default
	readonly comment?: string;
	// `present` (by default): appends the block or replaces its content; `absent`: removes it with the markers
	readonly state?: FileLineState;
}
```

Types above: [`FileLineState`](#filectxline), [`FileEditOperation`](#filectxline).

Errors:

- `operations.file.not-found` `{ path: string; operation: FileEditOperation }`
- `operations.file.block-invalid-name` `{ name: string }`
- `operations.file.block-invalid-comment` `{ comment: string }`
- `operations.file.block-end-without-begin` `{ path: string; begin: string; end: string }`
- `operations.file.block-begin-without-end` `{ path: string; begin: string; end: string }`
- `operations.file.block-content-markers` `{ name: string }`

Example:

```ts
await file(ctx).block({ path: '/etc/hosts', name: 'internal', content: '10.0.0.5 db.internal\n10.0.0.6 cache.internal' });
```

### `file(ctx).directory`

A directory with its parents, and its mode and owner when given (not recursive); a file in its place is an error.

```ts
await file(ctx).directory(options: FileDirectoryOptions): Promise<StepResult>

interface FileDirectoryOptions {
	readonly path: string;
	readonly mode?: string;
	readonly owner?: string;
}
```

Errors: `operations.file.not-directory` `{ path: string }`.

### `file(ctx).removed`

Nothing at the path: a file, a symlink or a directory with its content is removed; `ok` when there is none.

```ts
await file(ctx).removed(path: string): Promise<StepResult>
```

Errors: none of its own.

### `file(ctx).rsync`

A local directory copied to the host with rsync; a dry run decides whether anything differs, `ok` when nothing.

```ts
await file(ctx).rsync(localDirectory: string, remoteDirectory: string, options?: FileRsyncOptions): Promise<StepResult>

interface FileRsyncOptions {
	readonly delete?: boolean;
	readonly exclude?: readonly string[];
}
```

Errors: none of its own.

### `file(ctx).tree`

A local directory uploaded file by file: changed files go to a staging copy of the whole tree, `validate` checks it,
then they are moved into place. Only files listed in the remote `manifest` are ever deleted. `changedPaths` of the
result tell deferred actions what to restart.

```ts
await file(ctx).tree(options: FileTreeOptions): Promise<FileTreeResult>

interface FileTreeOptions {
	readonly localDirectory: string;
	readonly remoteDirectory: string;
	// globs relative to `localDirectory`; everything by default
	readonly include?: readonly string[];
	readonly exclude?: readonly string[];
	readonly files?: readonly TreeGeneratedFile[];
	// 'deploy' or 'deploy:deploy': of uploaded files and of the directories they are moved into
	readonly owner?: string;
	// remote path of the manifest: only files listed there are ever deleted
	readonly manifest: string;
	// receives the staging copy of the whole new tree; failing leaves the host untouched
	readonly validate?: (stagingDirectory: string) => Promise<unknown>;
	// subdirectories copied with rsync as a whole, without per-file diff
	readonly rsyncDirectories?: readonly string[];
}

interface TreeGeneratedFile {
	// relative to the tree
	readonly path: string;
	readonly content: Buffer | string;
	// '0644' by default
	readonly mode?: string;
}

interface FileTreeResult extends StepResult {
	readonly files: readonly TreeFileResult[];
	// new and modified files (would change in `--check`): what deferred actions react to
	readonly changedPaths: readonly string[];
	readonly removedPaths: readonly string[];
}

interface TreeFileResult {
	// relative to the tree; directories from `rsyncDirectories` end with `/`
	readonly path: string;
	readonly status: StepStatus;
	readonly removed?: true;
	readonly diff?: StructuredPatch;
}
```

Errors:

- `operations.file.tree-outside-paths` `{ paths: string[] }`
- `operations.file.tree-duplicate-paths` `{ paths: string[] }`

Example:

```ts
const { changedPaths } = await file(ctx).tree({
	localDirectory: localPath(ctx, 'deployments/app'),
	remoteDirectory: '/srv/app',
	owner: 'deploy',
	manifest: '/srv/app/.taskop/manifest.json',
	validate: async (stagingDirectory) => docker(ctx).composeConfig({ projectDirectory: stagingDirectory }),
});
```

### `file(ctx).pick`

A question per step of the navigation, in tasks and deferred actions; the chosen path is absolute and under `root`.
Without a terminal it fails with `nonInteractiveHint`: give the path as a var instead.

```ts
await file(ctx).pick(options: FilePickOptions): Promise<string>

interface FilePickOptions {
	readonly where: PickWhere;
	// absolute; the navigation never goes above it
	readonly root: string;
	// where the navigation begins, `root` by default; `~` and `~/…` — the home of the user of the connection.
	// Outside `root` or unknown — `root`
	readonly start?: string;
	readonly kind: PickKind;
	// files only, folders are always shown: an extension `.sql` or a glob `*.tar.gz`
	readonly filter?: readonly string[];
	readonly message: string;
	// shown without a terminal instead of the question: which `--var` replaces the choice
	readonly nonInteractiveHint: string;
}

type PickWhere = 'host' | 'local';

type PickKind = 'any' | 'directory' | 'file';
```

Errors:

- `operations.file.pick-relative-root` `{ root: string }`
- `operations.file.pick-unreadable-root` `{ root: string; detail: string }`
- `operations.file.pick-nothing` `{ root: string }`
- `operations.file.pick-outside-root` `{ path: string; root: string }`

Example:

```ts
const dump = await file(ctx).pick({
	where: 'host',
	root: '/srv/backups',
	kind: 'file',
	filter: ['*.sql.gz'],
	message: 'Dump to restore',
	nonInteractiveHint: 'Set the dump: --var dump=/srv/backups/app.sql.gz',
});
```

## hostname

```ts
hostname(ctx: ChangeContext): HostnameApi
```

Sets the host's hostname.

### `hostname(ctx).set`

The running hostname and /etc/hostname, both by `hostnamectl`. A single label (RFC 1123), not a domain name;
/etc/hosts is not touched.

```ts
await hostname(ctx).set(name: string): Promise<StepResult>
```

Errors: `operations.hostname.invalid-name` `{ name: string }`.

Example:

```ts
await hostname(ctx).set('web1');
```

## one-password

```ts
createOnePassword(options: OnePasswordLocalOptions): LocalOnePassword
createOnePassword(options: OnePasswordRemoteOptions): RemoteOnePassword

interface OnePasswordLocalOptions {
	// in logs, error messages and preflight; unique in the config
	readonly name: string;
	readonly mode: 'local';
	// `--account` of `op`; without it — the default account of the desktop app
	readonly account?: string;
}

type OnePasswordRemoteOptions = OnePasswordRemoteBaseOptions & (
	| { readonly connect: (host: RemoteSecretHost) => OnePasswordConnect; readonly serviceAccount?: never }
	| { readonly serviceAccount: OnePasswordServiceAccount; readonly connect?: never }
);

interface OnePasswordRemoteBaseOptions {
	readonly name: string;
	readonly mode: 'remote';
	// where the `preflight` check runs; all hosts of the plan by default
	readonly hosts?: HostSelector;
	// `keys` for Connect (no rate limits), `auth` for a service account by default: every read counts against its limit
	readonly preflight?: OnePasswordPreflight;
}

type OnePasswordPreflight = 'auth' | 'keys';

interface OnePasswordConnect {
	readonly url: string;
	readonly tokenFile: string;
}

interface OnePasswordServiceAccount {
	readonly tokenFile: string;
}
```

A secret source of 1Password. `local` reads with `op` on the machine running `taskop`: the keys and templates declared
in the config are preloaded and checked at once. `remote` resolves them on the host (Connect or a service account):
the values never leave it. Put the source into `preflight` to check them before the first task.

Example:

```ts
export const secrets = createOnePassword({ name: 'op', mode: 'local' });
export const databaseUrl = secrets.key('op://Deploy/app/DATABASE_URL');

export const hostSecrets = createOnePassword({
	name: 'host-op',
	mode: 'remote',
	connect: () => ({ url: 'http://op-connect.example.com:8080', tokenFile: '/etc/taskop/op-connect-token' }),
});
```

```ts
findTemplateReferences(content: string): string[]
```

Finds the `{{ op://vault/item/field }}` references in a template text: unique, in order of first occurrence.

Errors: none of its own.

```ts
renderTemplate(content: string, values: ReadonlyMap<string, string>): string
```

Puts the values into the references of a template text; a reference without a value is an error.

Errors: `operations.one-password.missing-value` `{ reference: string }`.

`localOnePassword` below is what `createOnePassword` returns (`LocalOnePassword`). A local source of 1Password: keys and templates declared in the config, read with `op` on the machine running `taskop`. Extends `PreflightCheck`.

### `localOnePassword.key`

Declares a key for a 1Password field in the config. It is preloaded with the others unless `lazy`; with
`secret: false` it is a plain value (a login name) that is not masked: the masker treats any string containing a
secret as secret, so a login name inside a path would make the path a secret too.

```ts
localOnePassword.key(reference: string, options?: LocalKeyOptions & { readonly secret?: true }): LocalSecretKey
localOnePassword.key(reference: string, options: LocalKeyOptions & { readonly secret: false }): LocalPlainKey

interface LocalKeyOptions extends LocalLazyOptions {
	// `false` — the value is read and preloaded like the others, but not masked
	readonly secret?: boolean;
}

interface LocalLazyOptions {
	// `true` — left out of the preload: read when first used, so a run that never uses it does not wait for it and
	// a missing field fails only the task that needs it
	readonly lazy?: boolean;
}

interface LocalPlainKey {
	readonly label: string;
	read: (ctx: AnyContext) => Promise<string>;
}

type OnePasswordReadFailure = CodedTextFrom<OnePasswordReadFailureParams>;

/** Why a key of 1Password was not read locally: the stderr of `op` as is, empty when it printed none. */
type OnePasswordReadFailureParams = {
	readonly 'operations.one-password.read-failed': { readonly reference: string; readonly detail: string };
};
```

Errors:

- `operations.one-password.not-signed-in` `{ name: string; detail: string }`
- `operations.one-password.load-failed` `{ name: string; failures: OnePasswordReadFailure[] }`
- `operations.one-password.declared-late` `{ name: string; reference: string }`

Example:

```ts
export const registryUser = secrets.key('op://Deploy/registry/username', { secret: false });
export const registryToken = secrets.key('op://Deploy/registry/token');
```

### `localOnePassword.template`

A template file, read on declaration: its references are preloaded and checked with the keys. A path relative
to the current directory, or a file URL (`new URL('./x.tpl', import.meta.url)`).

```ts
localOnePassword.template(path: string | URL, options?: LocalLazyOptions): OnePasswordTemplate

interface OnePasswordTemplate {
	readonly path: string;
	readonly references: readonly string[];
}
```

Types above: [`LocalLazyOptions`](#localonepasswordkey).

Errors: none of its own.

### `localOnePassword.templates`

Every file matching the glob as a template, in alphabetical order; `cwd` — the current directory by default.

```ts
localOnePassword.templates(pattern: string, options?: LocalTemplatesOptions): readonly OnePasswordTemplate[]

interface LocalTemplatesOptions extends LocalLazyOptions {
	readonly cwd?: string | URL;
}
```

Types above: [`LocalLazyOptions`](#localonepasswordkey), [`OnePasswordTemplate`](#localonepasswordtemplate).

Errors: none of its own.

`localOnePassword(ctx)` gives `LocalOnePasswordApi`.

### `localOnePassword(ctx).render`

Renders the `{{ op://… }}` references of a template on the machine running `taskop`; the result is a secret as
a whole.

```ts
await localOnePassword(ctx).render(template: OnePasswordTemplate, options?: OnePasswordRenderOptions): Promise<SecretValue>

interface OnePasswordRenderOptions {
	// the text of the template before its references are put in, e.g. values of the vars of the host
	readonly transform?: (content: string) => string;
}
```

Types above: [`OnePasswordTemplate`](#localonepasswordtemplate), [`OnePasswordReadFailure`](#localonepasswordkey).

Errors:

- `operations.one-password.missing-value` `{ reference: string }`
- `operations.one-password.not-signed-in` `{ name: string; detail: string }`
- `operations.one-password.load-failed` `{ name: string; failures: OnePasswordReadFailure[] }`
- `operations.one-password.undeclared-template` `{ name: string; path: string }`

Example:

```ts
const envTemplate = secrets.template(new URL('./env/app.env.tpl', import.meta.url));

// in a task
await file(ctx).content({ path: '/srv/app/env/app.env', content: await secrets(ctx).render(envTemplate), mode: '0600' });
```

`remoteOnePassword` below is what `createOnePassword` returns (`RemoteOnePassword`). A remote source of 1Password: keys and templates resolved by `op` on the host, the values stay there. Extends `PreflightCheck`.

### `remoteOnePassword.key`

Declares a key for a 1Password field. It has no `read`: the value exists only on the host, in the `env` of a command.

```ts
remoteOnePassword.key(reference: string): RemoteSecretKey

interface RemoteSecretKey extends RemoteSecretExpression {
	readonly reference: string;
}
```

Errors:

- `operations.one-password.op-missing` `{ name: string; hostName: string }`
- `operations.one-password.token-unreadable` `{ name: string; path: string; hostName: string }`
- `operations.one-password.connect-unreachable` `{ name: string; url: string; hostName: string; detail: string }`
- `operations.one-password.remote-not-signed-in` `{ name: string; hostName: string; detail: string }`
- `operations.one-password.unreadable-keys` `{ name: string; hostName: string; references: string[] }`

### `remoteOnePassword.template`

A template file, read on declaration: its references are checked by the preflight with `preflight: 'keys'`.

```ts
remoteOnePassword.template(path: string | URL): OnePasswordTemplate
```

Types above: [`OnePasswordTemplate`](#localonepasswordtemplate).

Errors: none of its own.

### `remoteOnePassword.templates`

Every file matching the glob as a template; `cwd` — the current directory by default.

```ts
remoteOnePassword.templates(pattern: string, options?: { cwd?: string | URL }): readonly OnePasswordTemplate[]
```

Types above: [`OnePasswordTemplate`](#localonepasswordtemplate).

Errors: none of its own.

`remoteOnePassword(ctx)` gives `RemoteOnePasswordApi`.

### `remoteOnePassword(ctx).inject`

Renders the template on the host with one `op inject` into `output`; `changed` only when the output differs.
The values never leave the host.

```ts
await remoteOnePassword(ctx).inject(template: OnePasswordTemplate, options: OnePasswordInjectOptions): Promise<StepResult>

interface OnePasswordInjectOptions {
	// on the host, e.g. '/run/app-env/api.env'; its directory must exist
	readonly output: string;
	// '0600' by default
	readonly mode?: string;
	readonly owner?: string;
	// the text of the template before it goes to `op inject`, e.g. values of the vars of the host put in; `op` rejects
	// any `{{ }}` but a reference. References it adds are not checked by the preflight
	readonly transform?: (content: string) => string;
}
```

Types above: [`OnePasswordTemplate`](#localonepasswordtemplate).

Errors:

- `operations.one-password.undeclared-template` `{ name: string; path: string }`
- `operations.one-password.op-missing` `{ name: string; hostName: string }`
- `operations.one-password.token-unreadable` `{ name: string; path: string; hostName: string }`
- `operations.one-password.connect-unreachable` `{ name: string; url: string; hostName: string; detail: string }`
- `operations.one-password.remote-not-signed-in` `{ name: string; hostName: string; detail: string }`
- `operations.one-password.unreadable-keys` `{ name: string; hostName: string; references: string[] }`

Example:

```ts
const envTemplate = hostSecrets.template(new URL('./env/app.env.tpl', import.meta.url));

// in a task
await hostSecrets(ctx).inject(envTemplate, { output: '/srv/app/env/app.env', owner: 'deploy' });
```

### `remoteOnePassword(ctx).run`

`op run --env-file … -- <command>` on the host: `op` masks the values in the output.

```ts
await remoteOnePassword(ctx).run(options: OnePasswordRunOptions): Promise<ExecResult>

interface OnePasswordRunOptions extends Pick<CommandOptions, 'ignoreErrors' | 'nothrow' | 'quiet' | 'readOnly' | 'timeout'> {
	// the variables of the command: `NAME=op://…` lines
	readonly envFile: OnePasswordTemplate;
	readonly command: RawShell;
}
```

Types above: [`OnePasswordTemplate`](#localonepasswordtemplate).

Errors:

- `operations.one-password.undeclared-template` `{ name: string; path: string }`
- `operations.one-password.op-missing` `{ name: string; hostName: string }`
- `operations.one-password.token-unreadable` `{ name: string; path: string; hostName: string }`
- `operations.one-password.connect-unreachable` `{ name: string; url: string; hostName: string; detail: string }`
- `operations.one-password.remote-not-signed-in` `{ name: string; hostName: string; detail: string }`
- `operations.one-password.unreadable-keys` `{ name: string; hostName: string; references: string[] }`

## probe

```ts
probe(ctx: HostContext): ProbeApi
```

Read-only state of the host for health checks: ports, units, disk, uptime, load, certificates.

### `probe(ctx).ports`

TCP ports in LISTEN (`ss -ltn`).

```ts
await probe(ctx).ports(): Promise<ListeningPort[]>
```

Errors: none of its own.

### `probe(ctx).units`

Whether each unit is active, in the order of `names`; an unknown unit is `inactive`.

```ts
await probe(ctx).units(names: readonly string[]): Promise<UnitActivity[]>

interface UnitActivity {
	readonly name: string;
	readonly active: boolean;
	// `active`, `inactive`, `failed`, `activating`, …
	readonly activeState: UnitActiveState;
}
```

Errors: none of its own.

### `probe(ctx).failedUnits`

Names of the units in the `failed` state.

```ts
await probe(ctx).failedUnits(): Promise<string[]>
```

Errors: none of its own.

### `probe(ctx).disk`

Total, used and free space of the filesystem containing a path, `/` by default.

```ts
await probe(ctx).disk(path?: string): Promise<DiskUsage>

interface DiskUsage {
	readonly path: string;
	readonly totalBytes: number;
	readonly usedBytes: number;
	// available to a regular user: the blocks reserved for root are not counted
	readonly freeBytes: number;
	// of what a regular user can take (`used + free`), 0–100
	readonly freePercent: number;
}
```

Errors: none of its own.

Example:

```ts
const { freePercent } = await probe(ctx).disk();

if (freePercent < 10) {
	log(ctx).warn(`only ${freePercent}% of the disk is free`);
}
```

### `probe(ctx).uptime`

Seconds since the boot and the moment of the boot, from `/proc/uptime`.

```ts
await probe(ctx).uptime(): Promise<UptimeState>
```

Errors: none of its own.

### `probe(ctx).load`

`/proc/loadavg` and `MemAvailable` of `/proc/meminfo`.

```ts
await probe(ctx).load(): Promise<LoadState>
```

Errors: none of its own.

### `probe(ctx).certificate`

When the TLS certificate on a port expires; `undefined` — no TLS on the port (or no answer). Needs `openssl` on
the host.

```ts
await probe(ctx).certificate(options: CertificateOptions): Promise<CertificateState | undefined>
```

Errors: none of its own.

Example:

```ts
const certificate = await probe(ctx).certificate({ port: 443, serverName: 'app.example.com' });
```

## sysctl

```ts
sysctl(ctx: ChangeContext): SysctlApi
```

Kernel parameters of the host, kept in `/etc/sysctl.d`.

### `sysctl(ctx).set`

A file of `/etc/sysctl.d` with these values, applied with `sysctl --system` when it changed. The whole file is
ours: values left out of `values` disappear from it.

```ts
await sysctl(ctx).set(options: SysctlSetOptions): Promise<StepResult>

interface SysctlSetOptions {
	// file name without `.conf`: '90-disable-ipv6' → /etc/sysctl.d/90-disable-ipv6.conf
	readonly name: string;
	// 'net.ipv6.conf.all.disable_ipv6' → 1; the order is kept in the file
	readonly values: Readonly<Record<string, SysctlValue>>;
	// the first line of the file, after `# `
	readonly comment?: string;
}

type SysctlValue = number | string;
```

Errors:

- `operations.sysctl.invalid-file-name` `{ name: string }`
- `operations.sysctl.empty-values` `{ name: string }`
- `operations.sysctl.invalid-keys` `{ name: string; keys: string[] }`
- `operations.sysctl.multiline` `{ name: string; keys: string[]; comment: boolean }` — `keys` — the values with a line break; `comment` — the comment has one

Example:

```ts
await sysctl(ctx).set({ name: '90-overcommit', values: { 'vm.overcommit_memory': 1 }, comment: 'for redis' });
```

## systemd

```ts
systemd(ctx: ChangeContext): SystemdApi
```

Units of systemd on the host: their state, enabling, starting and masking, restarts.

### `systemd(ctx).status`

Whether a unit is enabled and active; read-only, also in `--check`. An unknown unit is disabled and inactive.

```ts
await systemd(ctx).status(name: string, options?: SystemdReadOptions): Promise<ServiceStatus>

type SystemdReadOptions = Pick<CommandOptions, 'quiet'>;

interface ServiceStatus {
	readonly enabled: boolean;
	readonly active: boolean;
	// `enabled`, `disabled`, `masked`, …; `none` — an unknown unit
	readonly unitFileState: UnitFileState;
	// `active`, `inactive`, `failed`, `activating`, …
	readonly activeState: UnitActiveState;
}
```

Errors: none of its own.

### `systemd(ctx).service`

A unit enabled or disabled, started or stopped, masked or not — only what is set is brought to the state, with
the `systemctl` actions it needs in one command.

```ts
await systemd(ctx).service(options: ServiceOptions): Promise<StepResult>

interface ServiceOptions extends DesiredServiceState {
	readonly name: string;
}

interface DesiredServiceState {
	readonly enabled?: boolean;
	readonly state?: ServiceState;
	// `true` — `mask`: unlike a disabled unit, it can't be started by D-Bus or a dependency (`bluetooth`);
	// `enabled` and `state` are ignored then. `false` — unmask before applying them.
	readonly masked?: boolean;
}

type ServiceState = 'started' | 'stopped';
```

Errors: none of its own.

Example:

```ts
await systemd(ctx).service({ name: 'docker', enabled: true, state: 'started' });
await systemd(ctx).service({ name: 'bluetooth', masked: true });
```

### `systemd(ctx).restart`

`systemctl restart`; always `changed`.

```ts
await systemd(ctx).restart(name: string): Promise<StepResult>
```

Errors: none of its own.

## timezone

```ts
timezone(ctx: ChangeContext): TimezoneApi
```

Sets the host's time zone.

### `timezone(ctx).set`

Sets the time zone with `timedatectl`, by its tz database name. Without timedated the current zone is unknown,
and setting it fails with the `timedatectl` error.

```ts
await timezone(ctx).set(name: string): Promise<StepResult>
```

Errors: none of its own.

Example:

```ts
await timezone(ctx).set('UTC');
```

## ufw

```ts
ufw(ctx: ChangeContext): UfwApi
```

Manages the host's ufw firewall: `allow` rules, default policies, enabling, drift checks.

### `ufw(ctx).allow`

One `allow` rule; rules are checked with `ufw show added`, so they can be added before ufw is enabled.

```ts
await ufw(ctx).allow(options: UfwAllowOptions): Promise<StepResult>

interface UfwAllowOptions {
	// 2222 or a range '6000:6007' (a range needs `proto`)
	readonly port: number | string;
	readonly proto?: UfwProtocol;
	// an address or a subnet: '10.0.0.0/24'; anywhere when absent
	readonly from?: string;
}
```

Errors: none of its own.

### `ufw(ctx).rules`

The described state; a rule for the port of the current connection is never deleted, and rules this operation
can't read (`deny`, `limit`, app profiles, interfaces, comments) are left alone with a warning.

```ts
await ufw(ctx).rules(options: UfwRulesOptions): Promise<StepResult>

interface UfwRulesOptions {
	// exactly these `allow` rules: missing ones are added, other `allow` rules are deleted
	readonly rules: readonly UfwAllowOptions[];
	// `ufw default <policy> incoming|outgoing`
	readonly defaults?: UfwDefaults;
}

interface UfwDefaults {
	readonly incoming?: UfwPolicy;
	readonly outgoing?: UfwPolicy;
}
```

Types above: [`UfwAllowOptions`](#ufwctxallow).

Errors: none of its own.

Example:

```ts
await ufw(ctx).rules({
	rules: [{ port: 22, proto: 'tcp' }, { port: 443, proto: 'tcp' }, { port: 5432, proto: 'tcp', from: '10.0.0.0/24' }],
	defaults: { incoming: 'deny', outgoing: 'allow' },
});
await ufw(ctx).enable();
```

### `ufw(ctx).enable`

`ufw --force enable`: without `--force` ufw asks whether the ssh connection may be dropped.

```ts
await ufw(ctx).enable(): Promise<StepResult>
```

Errors: none of its own.

### `ufw(ctx).isActive`

Read-only; `false` also when ufw is not installed.

```ts
await ufw(ctx).isActive(): Promise<boolean>
```

Errors: none of its own.

### `ufw(ctx).drift`

Read-only, for health checks: the same comparison as `rules`, without changing anything.

```ts
await ufw(ctx).drift(options: UfwRulesOptions): Promise<UfwDrift>

interface UfwDrift {
	// `ufw allow 80/tcp`
	readonly missing: readonly string[];
	// `ufw allow 9000/tcp`; also an extra rule of the current connection port that `rules` keeps
	readonly extra: readonly string[];
	readonly defaults: readonly UfwDefaultDrift[];
	// lines `rules` doesn't read and leaves alone
	readonly unmanaged: readonly string[];
}

interface UfwDefaultDrift {
	readonly direction: UfwDirection;
	// absent — ufw printed none
	readonly actual?: UfwPolicy;
	readonly expected: UfwPolicy;
}
```

Types above: [`UfwRulesOptions`](#ufwctxrules).

Errors: none of its own.

## user

```ts
user(ctx: ChangeContext): UserApi
```

Users of the host: groups, shell and authorized ssh keys.

### `user(ctx).ensure`

Creates the user if missing, then brings groups, shell and authorized keys to the described state; unset fields
are left as they are. Every authorized key must be a public OpenSSH key on one line.

```ts
await user(ctx).ensure(options: UserEnsureOptions): Promise<StepResult>

interface UserEnsureOptions {
	readonly name: string;
	// supplementary groups, exactly these: missing ones are added, the rest removed; the groups must exist
	readonly groups?: readonly string[];
	// e.g. '/bin/bash'
	readonly shell?: string;
	// the whole `~/.ssh/authorized_keys`: a key left out of the list is removed from the file
	readonly authorizedKeys?: readonly string[];
}

type AuthorizedKeyProblem = CodedTextFrom<AuthorizedKeyProblemParams>;

/** Why a line of `authorizedKeys` is not a public OpenSSH key: `position` counts from 1, the line itself is never quoted. */
type AuthorizedKeyProblemParams = {
	readonly 'operations.user.key-private': { readonly position: number };
	readonly 'operations.user.key-multiline': { readonly position: number };
	readonly 'operations.user.key-not-a-line': { readonly position: number };
	readonly 'operations.user.key-broken': { readonly position: number; readonly type: string };
};
```

Errors:

- `operations.file.not-directory` `{ path: string }`
- `operations.user.invalid-name` `{ name: string }`
- `operations.user.invalid-keys` `{ problems: AuthorizedKeyProblem[] }`

Example:

```ts
const deployKey = readFileSync(new URL('./keys/deploy.pub', import.meta.url), 'utf8').trim();

await user(ctx).ensure({ name: 'deploy', groups: ['docker'], shell: '/bin/bash', authorizedKeys: [deployKey] });
```

## wait

```ts
wait(ctx: ChangeContext): WaitApi
```

Waiting on the host: for a port, a URL, or any condition.

```ts
class WaitTimeoutError extends TaskopError<'operations.wait.timeout', WaitTimeoutDetails>
new WaitTimeoutError(description: string | undefined, attempts: number)
```

`wait.until` ran out of attempts: a class of its own, so a task can catch it and say what did not come up.

### `wait(ctx).until`

Repeats `condition` until it returns `true`, `delay` apart; after `attempts` it fails with `operations.wait.timeout`.
Stops on `ctx.signal`. Not a step: it runs in `--check` too.

```ts
await wait(ctx).until(condition: () => Promise<boolean>, options: UntilOptions): Promise<void>

interface UntilOptions {
	readonly attempts: number;
	readonly delay: Duration;
	// for the error message: what was awaited
	readonly description?: string;
}
```

Errors: `operations.wait.timeout` `{ description?: string; attempts: number }` — `description` — of `wait.until`, absent when the caller gave none.

Example:

```ts
await wait(ctx).until(
	async () => (await probe(ctx).units(['app'])).every(({ active }) => active),
	{ attempts: 30, delay: '2s', description: 'app is active' },
);
```

### `wait(ctx).port`

A TCP port accepting connections, on the host itself by default: `ok` when it already does, otherwise it is tried
every `interval` (1s) up to `timeout` (60s). Nothing is awaited in `--check`.

```ts
await wait(ctx).port(options: WaitPortOptions): Promise<StepResult>

interface WaitPortOptions {
	readonly port: number;
	// on the host itself by default
	readonly host?: string;
	readonly timeout?: Duration;
	readonly interval?: Duration;
}
```

Errors: `operations.wait.timeout` `{ description?: string; attempts: number }` — `description` — of `wait.until`, absent when the caller gave none.

Example:

```ts
await wait(ctx).port({ port: 5432, timeout: '2m' });
```

### `wait(ctx).http`

A URL answering with `status` (200 by default), checked with curl on the host the same way as `port`.

```ts
await wait(ctx).http(options: WaitHttpOptions): Promise<StepResult>

interface WaitHttpOptions {
	readonly url: string;
	readonly status?: number;
	readonly timeout?: Duration;
	readonly interval?: Duration;
}
```

Errors: `operations.wait.timeout` `{ description?: string; attempts: number }` — `description` — of `wait.until`, absent when the caller gave none.

Example:

```ts
await wait(ctx).http({ url: 'http://127.0.0.1:8080/health', timeout: '90s' });
```
