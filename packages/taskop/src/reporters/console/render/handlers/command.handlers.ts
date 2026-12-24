import type { EventLocation, StepFinishedEvent } from 'taskop-core/client';

import { StepIndent } from '../../console-reporter.constants.ts';

import { formatCommandFinished, formatStep } from '../format/format-command.ts';
import type { RenderContext, RenderHandlers } from '../render-handlers.types.ts';

type CommandHandlers = Pick<
	RenderHandlers,
	| 'command.finished'
	| 'command.output'
	| 'command.started'
	| 'step.finished'
	| 'step.started'
>;

const stepKey = (location: EventLocation, stepId: number): string => (
	[
		location.hostName,
		location.taskId ?? location.actionName,
		stepId,
	].join('|')
);

const indentOf = ({ stepDepths }: RenderContext, location: EventLocation, stepId: number | undefined): string => {
	const depth = stepId === undefined ? 0 : stepDepths.get(stepKey(location, stepId)) ?? 0;

	return StepIndent.repeat(depth + 1);
};

const isCommandStep = ({ commandSteps }: RenderContext, event: StepFinishedEvent): boolean => {
	const key = stepKey(event, event.stepId);
	const commandStep = commandSteps.has(key);

	commandSteps.delete(key);

	return commandStep;
};

export const commandHandlers: CommandHandlers = {
	'step.started': (event, { stepDepths }) => {
		const parentDepth = event.parentStepId === undefined ? undefined : stepDepths.get(stepKey(event, event.parentStepId));

		stepDepths.set(stepKey(event, event.stepId), parentDepth === undefined ? 0 : parentDepth + 1);

		return [];
	},

	'step.finished': (event, context) => {
		const indent = indentOf(context, event, event.stepId);

		context.stepDepths.delete(stepKey(event, event.stepId));

		if (isCommandStep(context, event)) {
			return [];
		}

		return formatStep(event, indent, context);
	},

	'command.started': (event, { startedCommands, commandSteps }) => {
		startedCommands.set(event.commandId, event);

		if (event.stepId !== undefined && !event.condition) {
			commandSteps.add(stepKey(event, event.stepId));
		}

		return [];
	},

	'command.output': (event, context) => {
		const {
			colors,
			line,
			startedCommands,
			verbose,
		} = context;
		const started = startedCommands.get(event.commandId);

		if (!verbose && (event.quiet || started?.readOnly)) {
			return [];
		}

		const bar = event.stream === 'stderr' ? colors.red('│') : colors.dim('│');

		return [line(event.hostName, `${indentOf(context, event, started?.stepId)}${bar} ${event.line}`)];
	},

	'command.finished': (event, context) => {
		const started = context.startedCommands.get(event.commandId);

		context.startedCommands.delete(event.commandId);

		if (!started || (started.readOnly && !context.verbose)) {
			return [];
		}

		// a failed quiet command stays: it says what exactly went wrong
		if (started.quiet && !context.verbose && event.exitCode === 0 && !event.reason) {
			return [];
		}

		return formatCommandFinished(event, started, indentOf(context, started, started.stepId), context);
	},
};
