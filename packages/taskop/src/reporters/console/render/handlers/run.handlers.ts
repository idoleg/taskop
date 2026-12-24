import type { PreflightFinishedEvent } from 'taskop-core/client';

import { renderError } from '../../../../messages/index.ts';

import { formatPlan, formatRejectedRun } from '../format/format-plan.ts';
import { formatReport } from '../format/format-report.ts';
import type { RenderContext, RenderHandlers } from '../render-handlers.types.ts';

type RunHandlers = Pick<RenderHandlers, 'preflight.finished' | 'run.finished' | 'run.rejected' | 'run.started'>;

const formatPreflight = (event: PreflightFinishedEvent, { theme, colors }: RenderContext): string[] => {
	const target = event.hostName === undefined ? '' : ` ${theme.host(event.hostName)}`;

	if (event.ok) {
		return [`${theme.symbol('ok')} preflight ${event.checkName}${target}  ${theme.duration(event.durationMs)}`];
	}

	const message = event.error ? `: ${renderError(event.error)}` : '';

	return [`${colors.red(`✗ preflight ${event.checkName}`)}${target}${colors.red(message)}`];
};

export const runHandlers: RunHandlers = {
	'run.started': (event, { theme }) => formatPlan(event.plan, event.mode, theme),

	'run.rejected': (event, { colors }) => formatRejectedRun(event, colors),

	'preflight.finished': (event, context) => {
		if (event.ok && !context.verbose) {
			return [];
		}

		return formatPreflight(event, context);
	},

	'run.finished': (_, { theme, slowest }, state) => formatReport(state, theme, { slowest }),
};
