import type { UfwDirection, UfwPolicy } from 'taskop-shell';

// A default policy that differs from the expected one
export interface UfwDefaultDrift {
	readonly direction: UfwDirection;
	// absent — ufw printed none
	readonly actual?: UfwPolicy;
	readonly expected: UfwPolicy;
}

// How the host differs from what `rules` would make of it; all empty — nothing to change.
export interface UfwDrift {
	// `ufw allow 80/tcp`
	readonly missing: readonly string[];
	// `ufw allow 9000/tcp`; also an extra rule of the current connection port that `rules` keeps
	readonly extra: readonly string[];
	readonly defaults: readonly UfwDefaultDrift[];
	// lines `rules` doesn't read and leaves alone
	readonly unmanaged: readonly string[];
}
