import type { AnyContext, LocalSecretKey, PreflightCheck, SecretValue } from 'taskop-core';

import type { OnePasswordTemplate } from '../one-password.types.ts';

export interface OnePasswordLocalOptions {
	// in logs, error messages and preflight; unique in the config
	readonly name: string;
	readonly mode: 'local';
	// `--account` of `op`; without it — the default account of the desktop app
	readonly account?: string;
}

export interface OnePasswordRenderOptions {
	// the text of the template before its references are put in, e.g. values of the vars of the host
	readonly transform?: (content: string) => string;
}

export interface LocalOnePasswordApi {
	/**
	 * Renders the `{{ op://… }}` references of a template on the machine running `taskop`; the result is a secret as
	 * a whole.
	 * @example
	 * const envTemplate = secrets.template(new URL('./env/app.env.tpl', import.meta.url));
	 *
	 * // in a task
	 * await file(ctx).content({ path: '/srv/app/env/app.env', content: await secrets(ctx).render(envTemplate), mode: '0600' });
	 */
	render: (template: OnePasswordTemplate, options?: OnePasswordRenderOptions) => Promise<SecretValue>;
}

// A value kept in 1Password next to the secrets but public by itself (a login name): it is not registered in the masker,
// since every string containing it — `/home/<user>/app`, the ssh user — would become a secret too.
export interface LocalPlainKey {
	readonly label: string;
	read: (ctx: AnyContext) => Promise<string>;
}

export interface LocalLazyOptions {
	// `true` — left out of the preload: read when first used, so a run that never uses it does not wait for it and
	// a missing field fails only the task that needs it
	readonly lazy?: boolean;
}

export interface LocalKeyOptions extends LocalLazyOptions {
	// `false` — the value is read and preloaded like the others, but not masked
	readonly secret?: boolean;
}

export interface LocalTemplatesOptions extends LocalLazyOptions {
	readonly cwd?: string | URL;
}

export interface LocalOnePasswordKey {
	(reference: string, options?: LocalKeyOptions & { readonly secret?: true }): LocalSecretKey;
	(reference: string, options: LocalKeyOptions & { readonly secret: false }): LocalPlainKey;
}

/** A local source of 1Password: keys and templates declared in the config, read with `op` on the machine running `taskop`. */
export interface LocalOnePassword extends PreflightCheck {
	(ctx: AnyContext): LocalOnePasswordApi;
	/**
	 * Declares a key for a 1Password field in the config. It is preloaded with the others unless `lazy`; with
	 * `secret: false` it is a plain value (a login name) that is not masked: the masker treats any string containing a
	 * secret as secret, so a login name inside a path would make the path a secret too.
	 * @example
	 * export const registryUser = secrets.key('op://Deploy/registry/username', { secret: false });
	 * export const registryToken = secrets.key('op://Deploy/registry/token');
	 */
	readonly key: LocalOnePasswordKey;
	/**
	 * A template file, read on declaration: its references are preloaded and checked with the keys. A path relative
	 * to the current directory, or a file URL (`new URL('./x.tpl', import.meta.url)`).
	 */
	readonly template: (path: string | URL, options?: LocalLazyOptions) => OnePasswordTemplate;
	/** Every file matching the glob as a template, in alphabetical order; `cwd` — the current directory by default. */
	readonly templates: (pattern: string, options?: LocalTemplatesOptions) => readonly OnePasswordTemplate[];
}
