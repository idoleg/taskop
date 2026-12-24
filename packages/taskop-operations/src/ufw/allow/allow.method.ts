import { ensure, invoke } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { ufwAllow as ufwAllowCommand } from 'taskop-shell';

import { readAddedRules } from '../ufw.steps.ts';
import type { UfwAllowOptions } from '../ufw.types.ts';
import { allowRuleArguments, hasAllowRule } from '../ufw.utils.ts';

export const ufwAllow = async (ctx: ChangeContext, options: UfwAllowOptions): Promise<StepResult> => {
	const ruleArguments = allowRuleArguments(options);

	return ensure(ctx, {
		name: `ufw allow ${ruleArguments.join(' ')}`,
		check: async () => hasAllowRule(await readAddedRules(ctx), options),
		apply: async () => {
			await invoke(ctx, ufwAllowCommand, ruleArguments);
		},
	});
};
