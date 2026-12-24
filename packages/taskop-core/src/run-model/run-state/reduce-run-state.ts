import type { RunEvent } from '../run-event.types.ts';

import { commandHandlers } from './command.handlers.ts';
import { hostHandlers } from './host.handlers.ts';
import type { RunEventHandlers } from './run-event-handlers.types.ts';
import type { RunState } from './run-state.types.ts';
import { runHandlers } from './run.handlers.ts';
import { taskHandlers } from './task.handlers.ts';

const handlers: RunEventHandlers = {
	...runHandlers,
	...hostHandlers,
	...taskHandlers,
	...commandHandlers,
};

export const reduceRunState = (state: RunState, event: RunEvent): RunState => {
	// events from a newer version of the core may have types this reducer doesn't know
	if (!Object.hasOwn(handlers, event.type)) {
		return state;
	}

	// TypeScript can't correlate `handlers[event.type]` with the narrowed event, so the handler is widened
	const handler = handlers[event.type] as (state: RunState, event: RunEvent) => RunState;

	return handler(state, event);
};
