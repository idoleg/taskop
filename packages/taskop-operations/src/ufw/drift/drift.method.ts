import type { ChangeContext } from 'taskop-core';

import { currentConnectionPort, readAddedRules, readDefaults } from '../ufw.steps.ts';
import type { UfwRulesOptions } from '../ufw.types.ts';
import { planUfwRules } from '../ufw.utils.ts';

import type { UfwDrift } from './drift.types.ts';

export const ufwDrift = async (ctx: ChangeContext, { rules, defaults = {} }: UfwRulesOptions): Promise<UfwDrift> => {
	const current = await readAddedRules(ctx);
	const plan = planUfwRules(current, rules, currentConnectionPort(ctx));
	const currentDefaults = await readDefaults(ctx);

	return {
		missing: plan.add.map((ruleArguments) => `ufw allow ${ruleArguments.join(' ')}`),
		extra: [...plan.remove, ...plan.protected].map((ruleArguments) => `ufw ${ruleArguments.join(' ')}`),
		defaults: (['incoming', 'outgoing'] as const).flatMap((direction) => {
			const policy = defaults[direction];
			const actual = currentDefaults[direction];

			return policy === undefined || actual === policy ? [] : [{ direction, actual, expected: policy }];
		}),
		unmanaged: current.unmanaged,
	};
};
