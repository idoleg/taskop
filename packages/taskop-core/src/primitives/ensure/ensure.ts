import type { StructuredPatch } from 'diff';

import { assertHostContext } from '../../context/index.ts';
import { createStepResult, IgnoredFailure, runStep } from '../../execution/index.ts';

import type { ChangeContext, HostServices } from '../../context/index.ts';
import type { StepResult } from '../../execution/index.ts';
import { definePrimitiveFunction } from '../define-primitive.ts';

export interface EnsureOptions {
	name: string;
	// `true` — the state is already right, `apply` is not called
	check: () => Promise<boolean>;
	// `false` — it turned out nothing had to change (e.g. `docker compose up` recreated nothing): status `ok`
	apply: () => Promise<boolean | void>;
	// called only with `--diff`, before `apply`, while the old state is still there
	diff?: () => Promise<StructuredPatch | undefined>;
	ignoreErrors?: boolean;
}

// The base of every idempotent operation: one status vocabulary, and `--check` never calls `apply`.
export const ensure = definePrimitiveFunction(async (
	ctx: ChangeContext,
	services: HostServices,
	{ name, check, apply, diff, ignoreErrors }: EnsureOptions,
): Promise<StepResult> => {
	assertHostContext(ctx, 'ensure');

	return runStep(services, {
		name,
		ignoreErrors,
		ignored: () => IgnoredFailure,
		run: async () => {
			if (await check()) {
				return createStepResult('ok');
			}

			const patch = ctx.mode.diff && diff ? await diff() : undefined;

			if (ctx.mode.check) {
				return createStepResult('would-change', patch);
			}

			const changed = await apply();

			return changed === false ? createStepResult('ok') : createStepResult('changed', patch);
		},
	});
});
