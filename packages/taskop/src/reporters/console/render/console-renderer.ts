import type { RunEvent, RunState } from 'taskop-core/client';

import type { ConsoleRenderer, ConsoleRendererOptions } from './console-renderer.types.ts';
import { commandHandlers } from './handlers/command.handlers.ts';
import { hostHandlers } from './handlers/host.handlers.ts';
import { logHandlers } from './handlers/log.handlers.ts';
import { runHandlers } from './handlers/run.handlers.ts';
import { taskHandlers } from './handlers/task.handlers.ts';
import { createRenderContext } from './render-context.ts';
import type { RenderContext, RenderHandlers } from './render-handlers.types.ts';

const handlers: RenderHandlers = {
	...runHandlers,
	...hostHandlers,
	...taskHandlers,
	...commandHandlers,
	...logHandlers,
};

/**
 * Turns events of a run into console lines. It remembers started commands and the depth of steps between events,
 * so one renderer serves one run.
 */
export const createConsoleRenderer = (options: ConsoleRendererOptions): ConsoleRenderer => {
	const context = createRenderContext(options);

	return {
		render: (event, state): readonly string[] => {
			// the frontends ignore event types they don't know
			if (!Object.hasOwn(handlers, event.type)) {
				return [];
			}

			// TypeScript can't correlate `handlers[event.type]` with the narrowed event, so the handler is widened
			const handler = handlers[event.type] as (event: RunEvent, context: RenderContext, state: RunState) => readonly string[];

			return handler(event, context, state);
		},
	};
};
