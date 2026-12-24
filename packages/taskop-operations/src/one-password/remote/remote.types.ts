import type {
	ChangeContext,
	CommandOptions,
	ExecResult,
	HostSelector,
	PreflightCheck,
	RemoteSecretExpression,
	RemoteSecretHost,
	StepResult,
} from 'taskop-core';
import type { RawShell } from 'taskop-shell';

import type { OnePasswordTemplate } from '../one-password.types.ts';

// 1Password Connect reachable from the host; the token stays in a file on the host
export interface OnePasswordConnect {
	readonly url: string;
	readonly tokenFile: string;
}

export interface OnePasswordServiceAccount {
	readonly tokenFile: string;
}

// `keys`: every key and template reference is read on the host (values stay there); `auth`: only signing in
export type OnePasswordPreflight = 'auth' | 'keys';

interface OnePasswordRemoteBaseOptions {
	readonly name: string;
	readonly mode: 'remote';
	// where the `preflight` check runs; all hosts of the plan by default
	readonly hosts?: HostSelector;
	// `keys` for Connect (no rate limits), `auth` for a service account by default: every read counts against its limit
	readonly preflight?: OnePasswordPreflight;
}

export type OnePasswordRemoteOptions = OnePasswordRemoteBaseOptions & (
	| { readonly connect: (host: RemoteSecretHost) => OnePasswordConnect; readonly serviceAccount?: never }
	| { readonly serviceAccount: OnePasswordServiceAccount; readonly connect?: never }
);

// A key of a remote instance has no `read`: its value exists only on the host, it is passed in `env`
export interface RemoteSecretKey extends RemoteSecretExpression {
	readonly reference: string;
}

export interface OnePasswordInjectOptions {
	// on the host, e.g. '/run/app-env/api.env'; its directory must exist
	readonly output: string;
	// '0600' by default
	readonly mode?: string;
	readonly owner?: string;
	// the text of the template before it goes to `op inject`, e.g. values of the vars of the host put in; `op` rejects
	// any `{{ }}` but a reference. References it adds are not checked by the preflight
	readonly transform?: (content: string) => string;
}

export interface OnePasswordRunOptions extends Pick<CommandOptions, 'ignoreErrors' | 'nothrow' | 'quiet' | 'readOnly' | 'timeout'> {
	// the variables of the command: `NAME=op://…` lines
	readonly envFile: OnePasswordTemplate;
	readonly command: RawShell;
}

export interface RemoteOnePasswordApi {
	/**
	 * Renders the template on the host with one `op inject` into `output`; `changed` only when the output differs.
	 * The values never leave the host.
	 * @example
	 * const envTemplate = hostSecrets.template(new URL('./env/app.env.tpl', import.meta.url));
	 *
	 * // in a task
	 * await hostSecrets(ctx).inject(envTemplate, { output: '/srv/app/env/app.env', owner: 'deploy' });
	 */
	inject: (template: OnePasswordTemplate, options: OnePasswordInjectOptions) => Promise<StepResult>;
	/** `op run --env-file … -- <command>` on the host: `op` masks the values in the output. */
	run: (options: OnePasswordRunOptions) => Promise<ExecResult>;
}

/** A remote source of 1Password: keys and templates resolved by `op` on the host, the values stay there. */
export interface RemoteOnePassword extends PreflightCheck {
	(ctx: ChangeContext): RemoteOnePasswordApi;
	/** Declares a key for a 1Password field. It has no `read`: the value exists only on the host, in the `env` of a command. */
	readonly key: (reference: string) => RemoteSecretKey;
	/** A template file, read on declaration: its references are checked by the preflight with `preflight: 'keys'`. */
	readonly template: (path: string | URL) => OnePasswordTemplate;
	/** Every file matching the glob as a template; `cwd` — the current directory by default. */
	readonly templates: (pattern: string, options?: { cwd?: string | URL }) => readonly OnePasswordTemplate[];
}
