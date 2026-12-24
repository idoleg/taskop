/** `ActiveState` of a unit, as `systemctl is-active` prints it; `unknown` — a value of a newer systemd. */
export type UnitActiveState
	= | 'activating'
		| 'active'
		| 'deactivating'
		| 'failed'
		| 'inactive'
		| 'maintenance'
		| 'refreshing'
		| 'reloading'
		| 'unknown';

/**
 * `UnitFileState`, as `systemctl is-enabled` prints it; `none` — no unit file (an unknown unit),
 * `unknown` — a value of a newer systemd.
 */
export type UnitFileState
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

/** The state of `systemctl is-system-running`; `unknown` — a value of a newer systemd, or no answer. */
export type SystemState = 'degraded' | 'initializing' | 'maintenance' | 'offline' | 'running' | 'starting' | 'stopping' | 'unknown';

/** What `systemctl` does to a unit. */
export type SystemctlVerb = 'disable' | 'enable' | 'mask' | 'restart' | 'start' | 'stop' | 'unmask';

export interface SystemctlAction {
	readonly verb: SystemctlVerb;
	readonly unit: string;
	// `--now`: `enable` also starts the unit, `disable` and `mask` stop it
	readonly now?: boolean;
}

export interface UnitState {
	// as it was asked for: `docker`, not `docker.service`
	readonly name: string;
	// `docker.service`
	readonly id: string;
	readonly unitFileState: UnitFileState;
	readonly activeState: UnitActiveState;
	// depends on the type of the unit (`running`, `exited`, `listening`, `mounted`, …): to show, not to compare
	readonly subState: string;
}
