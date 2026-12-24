import { ensure, invoke, log } from 'taskop-core';
import type { ChangeContext } from 'taskop-core';
import { dockerComposeUp } from 'taskop-shell';

import type { OperationsText } from '../../shared/index.ts';
import { planCompose } from '../compose-plan/compose-plan.method.ts';
import type { ComposePlannedChange } from '../compose-plan/compose-plan.types.ts';
import { PlannedChangeColumns, plannedChangeRow } from '../compose-plan/compose-plan.utils.ts';
import type { ComposeUpOptions } from '../docker.types.ts';
import { composeUpArgs } from '../docker.utils.ts';

import type { ComposeUpResult } from './compose.types.ts';

export const dockerCompose = async (ctx: ChangeContext, options: ComposeUpOptions): Promise<ComposeUpResult> => {
	let planned: ComposePlannedChange[] | undefined;

	const result = await ensure(ctx, {
		name: `docker compose up ${options.projectDirectory}`,
		check: async () => {
			const attempt = await planCompose(ctx, options);

			planned = attempt.planned;

			if (!planned) {
				const warning: OperationsText = { code: 'operations.docker.dry-run-failed', params: { detail: attempt.error ?? '' } };

				log(ctx).warn(warning);

				return false;
			}

			if (planned.length > 0) {
				log(ctx).table({
					title: {
						code: 'operations.docker.compose-plan-title',
						params: { projectDirectory: options.projectDirectory },
					} satisfies OperationsText,
					columns: PlannedChangeColumns,
					rows: planned.map(plannedChangeRow),
				});
			}

			return planned.length === 0 && (attempt.unchecked ?? []).length === 0;
		},
		apply: async () => {
			const outcome = await invoke(ctx, dockerComposeUp, composeUpArgs(options));

			return outcome.executed && outcome.result;
		},
	});

	return { ...result, planned };
};
