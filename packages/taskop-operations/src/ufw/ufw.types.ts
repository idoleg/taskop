import type { StepResult } from 'taskop-core';
import type { UfwPolicy, UfwProtocol } from 'taskop-shell';

import type { UfwDrift } from './drift/drift.types.ts';

export type { UfwPolicy, UfwProtocol } from 'taskop-shell';

export interface UfwAllowOptions {
	// 2222 or a range '6000:6007' (a range needs `proto`)
	readonly port: number | string;
	readonly proto?: UfwProtocol;
	// an address or a subnet: '10.0.0.0/24'; anywhere when absent
	readonly from?: string;
}

export interface UfwDefaults {
	readonly incoming?: UfwPolicy;
	readonly outgoing?: UfwPolicy;
}

export interface UfwRulesOptions {
	// exactly these `allow` rules: missing ones are added, other `allow` rules are deleted
	readonly rules: readonly UfwAllowOptions[];
	// `ufw default <policy> incoming|outgoing`
	readonly defaults?: UfwDefaults;
}

export interface UfwApi {
	/** One `allow` rule; rules are checked with `ufw show added`, so they can be added before ufw is enabled. */
	allow: (options: UfwAllowOptions) => Promise<StepResult>;
	/**
	 * The described state; a rule for the port of the current connection is never deleted, and rules this operation
	 * can't read (`deny`, `limit`, app profiles, interfaces, comments) are left alone with a warning.
	 * @example
	 * await ufw(ctx).rules({
	 * 	rules: [{ port: 22, proto: 'tcp' }, { port: 443, proto: 'tcp' }, { port: 5432, proto: 'tcp', from: '10.0.0.0/24' }],
	 * 	defaults: { incoming: 'deny', outgoing: 'allow' },
	 * });
	 * await ufw(ctx).enable();
	 */
	rules: (options: UfwRulesOptions) => Promise<StepResult>;
	/** `ufw --force enable`: without `--force` ufw asks whether the ssh connection may be dropped. */
	enable: () => Promise<StepResult>;
	/** Read-only; `false` also when ufw is not installed. */
	isActive: () => Promise<boolean>;
	/** Read-only, for health checks: the same comparison as `rules`, without changing anything. */
	drift: (options: UfwRulesOptions) => Promise<UfwDrift>;
}
