import { cliText } from '../../../../messages/index.ts';

import { StepIndent } from '../../console-reporter.constants.ts';

import type { RenderHandlers } from '../render-handlers.types.ts';

type TaskHandlers = Pick<
	RenderHandlers,
	| 'deferred.finished'
	| 'deferred.requested'
	| 'deferred.started'
	| 'task.finished'
	| 'task.skipped'
	| 'task.started'
>;

export const taskHandlers: TaskHandlers = {
	// an empty line before every task: its steps and output read as one block. Not after a task: a failed host
	// reports all its skipped tasks in a row, and blank lines between them would only stretch the list
	'task.started': (event, { colors, line }) => {
		return ['', line(event.hostName, colors.dim(`▶ ${event.taskId}`))];
	},

	'task.finished': (event, { line, outcome, errorLines }) => {
		const finished = line(event.hostName, outcome(event.taskId, event.status, event.durationMs));

		if (!event.error) {
			return [finished];
		}

		return [finished, ...errorLines(event.hostName, event.error)];
	},

	'task.skipped': (event, { theme, colors, line }) => {
		const reason = colors.dim(`(${cliText('cli.task.skip-reason', { reason: event.reason })})`);

		return [
			line(event.hostName, `${theme.symbol('skipped')} ${event.taskId}  ${theme.status('skipped')} ${reason}`),
		];
	},

	'deferred.requested': (event, { colors, line, verbose }) => {
		if (!verbose) {
			return [];
		}

		return [line(event.hostName, colors.dim(`${StepIndent}↪ ${cliText('cli.task.deferred', { actionName: event.actionName })}`))];
	},

	'deferred.started': (event, { colors, line }) => {
		return [line(event.hostName, colors.dim(`▶ deferred ${event.actionName}`))];
	},

	'deferred.finished': (event, { line, outcome }) => {
		return [
			line(event.hostName, outcome(`deferred ${event.actionName}`, event.status, event.durationMs)),
		];
	},
};
