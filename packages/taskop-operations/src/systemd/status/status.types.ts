import type { CommandOptions } from 'taskop-core';
import type { UnitActiveState, UnitFileState } from 'taskop-shell';

export interface ServiceStatus {
	readonly enabled: boolean;
	readonly active: boolean;
	// `enabled`, `disabled`, `masked`, …; `none` — an unknown unit
	readonly unitFileState: UnitFileState;
	// `active`, `inactive`, `failed`, `activating`, …
	readonly activeState: UnitActiveState;
}

export type SystemdReadOptions = Pick<CommandOptions, 'quiet'>;
