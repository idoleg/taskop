import type { StepResult } from 'taskop-core';

import type { ComposePlannedChange } from '../compose-plan/compose-plan.types.ts';

export interface ComposeUpResult extends StepResult {
	// from the dry run before `up`; `undefined` — the dry run failed (e.g. the project is not uploaded yet in `--check`)
	readonly planned?: readonly ComposePlannedChange[];
}
