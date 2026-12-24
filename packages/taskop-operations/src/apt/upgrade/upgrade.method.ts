import { ensure, invoke } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { aptGetUpgrade, aptUpgradeSimulation } from 'taskop-shell';

import { aptUpdate } from '../update/update.method.ts';

import type { AptUpgradeOptions } from './upgrade.types.ts';

// The update runs inside the check, so it is a nested step: fresh lists alone don't make the upgrade `changed`.
export const aptUpgrade = async (ctx: ChangeContext, { full = false }: AptUpgradeOptions = {}): Promise<StepResult> => {
	const verb = full ? 'dist-upgrade' : 'upgrade';

	return ensure(ctx, {
		name: `apt ${verb}`,
		check: async () => {
			await aptUpdate(ctx);

			return (await invoke(ctx, aptUpgradeSimulation, verb, { quiet: true })).length === 0;
		},
		apply: async () => {
			await invoke(ctx, aptGetUpgrade, verb);
		},
	});
};
