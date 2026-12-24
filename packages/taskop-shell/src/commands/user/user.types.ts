import type { PasswdEntry } from '../invoking-user/invoking-user.types.ts';

/** A user with its groups. */
export interface UserAccount extends PasswdEntry {
	readonly primaryGroup: string;
	// the supplementary ones, without the primary group
	readonly groups: readonly string[];
}

export interface UseraddOptions {
	readonly name: string;
	readonly shell?: string;
	// supplementary
	readonly groups?: readonly string[];
}

export interface UsermodOptions {
	readonly name: string;
	readonly shell?: string;
	// supplementary, instead of the current ones
	readonly groups?: readonly string[];
}
