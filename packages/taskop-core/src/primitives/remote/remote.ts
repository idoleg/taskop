import type { CommandValue } from 'taskop-shell';

import { assertContextActive, assertHostContext } from '../../context/index.ts';
import { executeShell } from '../../execution/index.ts';

import type { HostContext, HostServices } from '../../context/index.ts';
import type { CommandOptions, CommandTag } from '../../execution/index.ts';
import { definePrimitiveFunction } from '../define-primitive.ts';

// remote(ctx, options)`command ${value}` or remote(ctx, options)(['command', value]): every value stays one word.
export const remote = definePrimitiveFunction((ctx: HostContext, services: HostServices, options: CommandOptions = {}): CommandTag => {
	assertHostContext(ctx, 'remote');

	return async (source: TemplateStringsArray | readonly CommandValue[], ...values: readonly unknown[]) => {
		// the tag may be kept in a variable and called after the task has finished
		assertContextActive(ctx);

		return executeShell({
			ctx,
			services,
			transport: services.transport,
			options,
			readOnlyPhase: ctx.kind === 'preflight' ? 'preflight' : undefined,
			hostMemo: services.hostMemo,
		}, source, values);
	};
});
