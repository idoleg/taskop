import type { RunEventHandlers } from './run-event-handlers.types.ts';
import { appendOutput, insertSlowest } from './update-run-state.ts';

type CommandHandlers = Pick<
	RunEventHandlers,
	'command.finished' | 'command.output' | 'command.started' | 'log' | 'log.dump' | 'log.table' | 'log.values'
>;

const ValueColumns = [{ key: 'label', label: '' }, { key: 'value', label: '' }] as const;

export const commandHandlers: CommandHandlers = {
	'command.started': (state, event) => ({
		...state,
		activeCommands: [...state.activeCommands, {
			commandId: event.commandId,
			hostName: event.hostName,
			taskId: event.taskId,
			command: event.command,
			name: event.name,
			readOnly: event.readOnly,
			startedAt: event.timestamp,
		}],
	}),

	'command.output': (state, event) =>
		appendOutput(state, event.hostName, {
			kind: 'command',
			commandId: event.commandId,
			stream: event.stream,
			line: event.line,
			quiet: event.quiet,
		}),

	'command.finished': (state, event) => {
		const command = state.activeCommands.find((active) => active.commandId === event.commandId);

		return {
			...state,
			activeCommands: state.activeCommands.filter((active) => active.commandId !== event.commandId),
			slowestCommands: command
				? insertSlowest(state.slowestCommands, {
					hostName: command.hostName,
					taskId: command.taskId,
					command: command.command,
					durationMs: event.durationMs,
				})
				: state.slowestCommands,
		};
	},

	// logs go to the same output tail as command lines, so they are shown in place
	'log': (state, event) => appendOutput(state, event.hostName, { kind: 'log', level: event.level, message: event.message }),

	'log.table': (state, { hostName, level, title, columns, rows }) => appendOutput(state, hostName, {
		kind: 'table',
		level,
		table: { title, columns, rows },
	}),

	'log.dump': (state, { hostName, level, title, value }) =>
		appendOutput(state, hostName, { kind: 'dump', level, title, value }),

	// a table of label and value, secrets already masked by the bus
	'log.values': (state, { hostName, level, message, values }) => appendOutput(state, hostName, {
		kind: 'table',
		level,
		table: { title: message, columns: ValueColumns, rows: values.map(({ label, value }) => ({ label, value })) },
	}),
};
