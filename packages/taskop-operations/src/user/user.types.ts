import type { StepResult } from 'taskop-core';

import type { UserEnsureOptions } from './ensure/ensure.types.ts';

// What `getent passwd` and `id` say about an existing user
export interface UserState {
	readonly home: string;
	readonly shell: string;
	readonly primaryGroup: string;
	// without the primary group
	readonly groups: readonly string[];
}

export interface UserApi {
	/**
	 * Creates the user if missing, then brings groups, shell and authorized keys to the described state; unset fields
	 * are left as they are. Every authorized key must be a public OpenSSH key on one line.
	 * @example
	 * const deployKey = readFileSync(new URL('./keys/deploy.pub', import.meta.url), 'utf8').trim();
	 *
	 * await user(ctx).ensure({ name: 'deploy', groups: ['docker'], shell: '/bin/bash', authorizedKeys: [deployKey] });
	 */
	ensure: (options: UserEnsureOptions) => Promise<StepResult>;
}
