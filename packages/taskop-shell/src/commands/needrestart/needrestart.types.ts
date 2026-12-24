/**
 * `NEEDRESTART-KSTA`: `current` — the running kernel is the newest one; `abi-upgrade` — the same version rebuilt;
 * `version-upgrade` — a newer version is installed; `unknown` — needrestart couldn't tell (no kernel image in /boot).
 */
export type KernelStatus = 'abi-upgrade' | 'current' | 'unknown' | 'version-upgrade';

export interface KernelState {
	readonly status: KernelStatus;
	readonly running: string;
	// the kernel the host would boot; `null` when needrestart couldn't tell
	readonly expected: string | null;
}
