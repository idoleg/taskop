import { structuredPatch } from 'diff';
import type { StructuredPatch } from 'diff';
import { ensure, invoke, log, maxStatus } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { ufwAllow, ufwDefault, ufwDelete } from 'taskop-shell';

import type { OperationsText } from '../../shared/index.ts';
import { currentConnectionPort, readAddedRules, readDefaults } from '../ufw.steps.ts';
import type { UfwDefaults, UfwRulesOptions } from '../ufw.types.ts';
import { planUfwRules } from '../ufw.utils.ts';

// One line of `ufw show added` appears or disappears: that is what `--diff` shows for a rule.
const rulePatch = (before: string, after: string): StructuredPatch =>
	structuredPatch('ufw show added', 'ufw show added', before, after);

const runSequentially = async (steps: readonly (() => Promise<StepResult>)[]): Promise<StepResult[]> =>
	steps.reduce<Promise<StepResult[]>>(
		async (previous, step) => [...await previous, await step()],
		Promise.resolve([]),
	);

const setDefaults = async (ctx: ChangeContext, defaults: UfwDefaults): Promise<StepResult[]> => {
	const directions = (['incoming', 'outgoing'] as const).flatMap((direction) => {
		const policy = defaults[direction];

		return policy === undefined ? [] : [{ direction, policy }];
	});

	if (directions.length === 0) {
		return [];
	}

	const current = await readDefaults(ctx);

	return runSequentially(directions.map(({ direction, policy }) => async () =>
		ensure(ctx, {
			name: `ufw default ${policy} ${direction}`,
			check: async () => Promise.resolve(current[direction] === policy),
			diff: async () => Promise.resolve(rulePatch(
				`default ${current[direction] ?? '?'} ${direction}\n`,
				`default ${policy} ${direction}\n`,
			)),
			apply: async () => {
				await invoke(ctx, ufwDefault, { policy, direction });
			},
		})));
};

// The plan is read once up front, so a step only has to apply its change.
const addRuleStep = (ctx: ChangeContext, ruleArguments: readonly string[]): (() => Promise<StepResult>) => async () =>
	ensure(ctx, {
		name: `ufw allow ${ruleArguments.join(' ')}`,
		check: async () => Promise.resolve(false),
		diff: async () => Promise.resolve(rulePatch('', `ufw allow ${ruleArguments.join(' ')}\n`)),
		apply: async () => {
			await invoke(ctx, ufwAllow, ruleArguments);
		},
	});

const deleteRuleStep = (ctx: ChangeContext, ruleArguments: readonly string[]): (() => Promise<StepResult>) => async () =>
	ensure(ctx, {
		name: `ufw delete ${ruleArguments.join(' ')}`,
		check: async () => Promise.resolve(false),
		diff: async () => Promise.resolve(rulePatch(`ufw ${ruleArguments.join(' ')}\n`, '')),
		apply: async () => {
			await invoke(ctx, ufwDelete, ruleArguments);
		},
	});

export const ufwRules = async (ctx: ChangeContext, { rules, defaults = {} }: UfwRulesOptions): Promise<StepResult> => {
	const current = await readAddedRules(ctx);
	const connectionPort = currentConnectionPort(ctx);
	const plan = planUfwRules(current, rules, connectionPort);

	current.unmanaged.forEach((line) =>
		log(ctx).warn({ code: 'operations.ufw.unmanaged-rule', params: { line } } satisfies OperationsText));
	plan.protected.forEach((ruleArguments) =>
		log(ctx).warn({
			code: 'operations.ufw.protected-rule',
			params: { port: connectionPort, rule: `ufw ${ruleArguments.join(' ')}` },
		} satisfies OperationsText));

	const results = [
		...await runSequentially([
			...plan.add.map((ruleArguments) => addRuleStep(ctx, ruleArguments)),
			...plan.remove.map((ruleArguments) => deleteRuleStep(ctx, ruleArguments)),
		]),
		...await setDefaults(ctx, defaults),
	];
	const status = maxStatus(results.map((result) => result.status));

	return { status, changed: status === 'changed' };
};
