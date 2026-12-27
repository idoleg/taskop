import type { CommandValue } from 'taskop-shell';

import { assertContextActive } from '../../context/index.ts';
import { executeShell } from '../../execution/index.ts';

import type { AnyContext, RunServices } from '../../context/index.ts';
import type { CommandOptions, CommandTag } from '../../execution/index.ts';
import { definePrimitiveFunction } from '../define-primitive.ts';

// The same as `remote`, but on the machine running `taskop`.
export const local = definePrimitiveFunction((ctx: AnyContext, services: RunServices, options: CommandOptions = {}): CommandTag =>
	async (source: TemplateStringsArray | readonly CommandValue[], ...values: readonly unknown[]) => {
		// the tag may be kept in a variable and called after the task has finished
		assertContextActive(ctx);

		return executeShell({
			ctx,
			services,
			transport: services.localTransport,
			options,
			readOnlyPhase: ctx.kind === 'run' || ctx.kind === 'preflight' ? ctx.kind : undefined,
		}, source, values);
	});
