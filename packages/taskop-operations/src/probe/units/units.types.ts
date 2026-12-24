import type { UnitActiveState } from 'taskop-shell';

export interface UnitActivity {
	readonly name: string;
	readonly active: boolean;
	// `active`, `inactive`, `failed`, `activating`, …
	readonly activeState: UnitActiveState;
}
