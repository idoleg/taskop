import type { RunEvent, RunEventType } from '../run-event.types.ts';

import type { RunState } from './run-state.types.ts';

export type RunEventHandlers = {
	readonly [Type in RunEventType]: (state: RunState, event: Extract<RunEvent, { type: Type }>) => RunState;
};
