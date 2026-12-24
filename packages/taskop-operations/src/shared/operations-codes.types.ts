import type { ComposeChangeAction, ComposeResourceKind } from 'taskop-shell';
import type { CodedTextFrom } from 'taskop-shell/errors';

// Type aliases, not interfaces, all through: details and params must fit `TextParams`, and an interface has no index
// signature. No value of a secret goes here: errors name variables, keys and positions, never what they hold.

type Empty = Record<string, never>;

// `config` — the config hash of the service differs, which also covers its environment and env files;
// `image` — the tag now points to another image than the container runs;
// `registry` — with `pull: 'always'`, the registry has another image under the tag than the one pulled
export type ComposeChangeReason = 'config' | 'image' | 'registry';

// Who checks the names of environment variables
export type DockerEnvOwner = 'composeEnvFile' | 'docker compose exec' | 'docker run';

// The operations that edit an existing file through `file.content`
export type FileEditOperation = 'file.block' | 'file.line';

/** Why a line of `authorizedKeys` is not a public OpenSSH key: `position` counts from 1, the line itself is never quoted. */
export type AuthorizedKeyProblemParams = {
	readonly 'operations.user.key-private': { readonly position: number };
	readonly 'operations.user.key-multiline': { readonly position: number };
	readonly 'operations.user.key-not-a-line': { readonly position: number };
	readonly 'operations.user.key-broken': { readonly position: number; readonly type: string };
};

export type AuthorizedKeyProblem = CodedTextFrom<AuthorizedKeyProblemParams>;

/** Why a key of 1Password was not read locally: the stderr of `op` as is, empty when it printed none. */
export type OnePasswordReadFailureParams = {
	readonly 'operations.one-password.read-failed': { readonly reference: string; readonly detail: string };
};

export type OnePasswordReadFailure = CodedTextFrom<OnePasswordReadFailureParams>;

/**
 * The codes of the errors the operations throw and the details of each. `detail` is foreign text as is: the stderr
 * of `op`, of `find`, of `docker compose`.
 */
export type OperationsErrorDetails = {
	readonly 'operations.apt.invalid-repository-name': { readonly name: string; readonly pattern: string };
	readonly 'operations.docker.invalid-env-names': { readonly owner: DockerEnvOwner; readonly names: readonly string[] };
	// the names of the variables only: the values are often secrets
	readonly 'operations.docker.unquotable-env-values': { readonly names: readonly string[] };
	readonly 'operations.docker.secret-env-without-command': Empty;
	readonly 'operations.docker.empty-exec-command': { readonly service: string };
	readonly 'operations.docker.multiline-secret-env': Empty;
	readonly 'operations.docker.compose-plan-failed': { readonly projectDirectory: string; readonly detail: string };
	readonly 'operations.docker.local-not-running': Empty;
	readonly 'operations.docker.multiline-login-user': Empty;
	readonly 'operations.env-secrets.missing': { readonly name: string; readonly variables: readonly string[] };
	readonly 'operations.env-secrets.declared-late': { readonly name: string; readonly variable: string };
	readonly 'operations.file.not-found': { readonly path: string; readonly operation: FileEditOperation };
	readonly 'operations.file.not-directory': { readonly path: string };
	readonly 'operations.file.tree-outside-paths': { readonly paths: readonly string[] };
	readonly 'operations.file.tree-duplicate-paths': { readonly paths: readonly string[] };
	readonly 'operations.file.pick-relative-root': { readonly root: string };
	readonly 'operations.file.pick-unreadable-root': { readonly root: string; readonly detail: string };
	readonly 'operations.file.pick-nothing': { readonly root: string };
	readonly 'operations.file.pick-outside-root': { readonly path: string; readonly root: string };
	readonly 'operations.file.block-invalid-name': { readonly name: string };
	readonly 'operations.file.block-invalid-comment': { readonly comment: string };
	readonly 'operations.file.block-end-without-begin': { readonly path: string; readonly begin: string; readonly end: string };
	readonly 'operations.file.block-begin-without-end': { readonly path: string; readonly begin: string; readonly end: string };
	readonly 'operations.file.block-content-markers': { readonly name: string };
	readonly 'operations.hostname.invalid-name': { readonly name: string };
	readonly 'operations.one-password.missing-value': { readonly reference: string };
	readonly 'operations.one-password.not-signed-in': { readonly name: string; readonly detail: string };
	readonly 'operations.one-password.load-failed': { readonly name: string; readonly failures: readonly OnePasswordReadFailure[] };
	readonly 'operations.one-password.declared-late': { readonly name: string; readonly reference: string };
	readonly 'operations.one-password.undeclared-template': { readonly name: string; readonly path: string };
	readonly 'operations.one-password.op-missing': { readonly name: string; readonly hostName: string };
	readonly 'operations.one-password.token-unreadable': { readonly name: string; readonly path: string; readonly hostName: string };
	readonly 'operations.one-password.connect-unreachable': {
		readonly name: string;
		readonly url: string;
		readonly hostName: string;
		readonly detail: string;
	};
	readonly 'operations.one-password.remote-not-signed-in': { readonly name: string; readonly hostName: string; readonly detail: string };
	readonly 'operations.one-password.unreadable-keys': {
		readonly name: string;
		readonly hostName: string;
		readonly references: readonly string[];
	};
	readonly 'operations.sysctl.invalid-file-name': { readonly name: string };
	readonly 'operations.sysctl.empty-values': { readonly name: string };
	readonly 'operations.sysctl.invalid-keys': { readonly name: string; readonly keys: readonly string[] };
	// `keys` — the values with a line break; `comment` — the comment has one
	readonly 'operations.sysctl.multiline': { readonly name: string; readonly keys: readonly string[]; readonly comment: boolean };
	readonly 'operations.user.invalid-name': { readonly name: string };
	readonly 'operations.user.invalid-keys': { readonly problems: readonly AuthorizedKeyProblem[] };
	// `description` — of `wait.until`, absent when the caller gave none
	readonly 'operations.wait.timeout': { readonly description?: string; readonly attempts: number };
};

export type OperationsErrorCode = keyof OperationsErrorDetails;

/** Every other text of the operations: log messages, tables of plans, options of questions. */
export type OperationsTextParams = AuthorizedKeyProblemParams & OnePasswordReadFailureParams & {
	readonly 'operations.archive.size': { readonly path: string; readonly bytes: number };
	readonly 'operations.archive.content-hash': { readonly path: string; readonly files: number; readonly sha256: string };
	// `detail` — the stderr of `docker compose up --dry-run`
	readonly 'operations.docker.dry-run-failed': { readonly detail: string };
	readonly 'operations.docker.registry-unchecked': { readonly images: readonly string[] };
	readonly 'operations.docker.compose-plan-title': { readonly projectDirectory: string };
	readonly 'operations.docker.column-action': Empty;
	readonly 'operations.docker.column-kind': Empty;
	readonly 'operations.docker.column-name': Empty;
	readonly 'operations.docker.column-reasons': Empty;
	readonly 'operations.docker.change-action': { readonly action: ComposeChangeAction };
	readonly 'operations.docker.change-kind': { readonly kind: ComposeResourceKind };
	// empty — neither the config nor the image differs: a dependency is recreated, most likely
	readonly 'operations.docker.change-reasons': { readonly reasons: readonly ComposeChangeReason[] };
	readonly 'operations.file.pick-unreadable': { readonly directory: string; readonly detail: string };
	readonly 'operations.file.pick-up': Empty;
	readonly 'operations.file.pick-here': Empty;
	readonly 'operations.file.pick-symlink': { readonly modifiedAt: string };
	readonly 'operations.ufw.unmanaged-rule': { readonly line: string };
	readonly 'operations.ufw.protected-rule': { readonly port: number; readonly rule: string };
};

export type OperationsTextCode = keyof OperationsTextParams;

/** A text an operation gives `log` or `ask`: the code and its params, checked against the map. */
export type OperationsText = CodedTextFrom<OperationsTextParams>;

/** Every code of the operations with its details or params: `taskop` has a text for each. */
export type OperationsCodes = OperationsErrorDetails & OperationsTextParams;
