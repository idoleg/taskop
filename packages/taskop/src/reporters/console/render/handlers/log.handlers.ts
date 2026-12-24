import { inspect } from 'node:util';

import type { LogDumpEvent, LogLevel, LogTableEvent } from 'taskop-core/client';
import type { TaskopText } from 'taskop-shell/errors';

import { formatTable, NoHostLabel } from '../../../../format/index.ts';
import { renderText } from '../../../../messages/index.ts';

import { DumpBreakLength, StepIndent } from '../../console-reporter.constants.ts';

import type { Paint } from '../../../../format/index.ts';
import type { RenderContext, RenderHandlers } from '../render-handlers.types.ts';

type LogHandlers = Pick<RenderHandlers, 'log' | 'log.dump' | 'log.table' | 'log.values'>;

const isHidden = (level: LogLevel, { verbose }: RenderContext): boolean => level === 'debug' && !verbose;

const levelPaint = (level: LogLevel, { colors }: RenderContext): Paint => {
	if (level === 'warn') {
		return colors.yellow;
	}

	return level === 'debug' ? colors.dim : colors.reset;
};

// a text, or the title of a table or a dump: a warning is marked
const messageLines = (hostName: string | undefined, level: LogLevel, message: TaskopText, context: RenderContext): string[] => {
	const marker = level === 'warn' ? '⚠ ' : '';
	const paint = levelPaint(level, context);

	return renderText(message).split('\n').map((text) => context.line(hostName, paint(`${StepIndent}${marker}${text}`)));
};

// what is left of the terminal after `[web1]   `; one column less, so that a full line doesn't wrap at the very edge
const contentWidth = (hostName: string | undefined, { columns }: RenderContext): number | undefined => {
	const terminalWidth = columns?.();

	return terminalWidth === undefined ? undefined : terminalWidth - `[${hostName ?? NoHostLabel}] ${StepIndent}`.length - 1;
};

const titleLines = (event: LogDumpEvent | LogTableEvent, context: RenderContext): string[] => {
	if (event.title === undefined) {
		return [];
	}

	return messageLines(event.hostName, event.level, event.title, context);
};

const formatLogTable = (event: LogTableEvent, context: RenderContext): string[] => {
	const { colors, line } = context;
	const { header, rows } = formatTable(event, contentWidth(event.hostName, context));
	const paint = levelPaint(event.level, context);

	return [
		...titleLines(event, context),
		...header.map((text) => line(event.hostName, colors.dim(`${StepIndent}${text}`))),
		...rows.map((text) => line(event.hostName, paint(`${StepIndent}${text}`))),
	];
};

// the value is already plain JSON with markers; `inspect` only lays it out, colored like `console.log`
const formatDump = (event: LogDumpEvent, context: RenderContext): string[] => {
	const text = inspect(
		event.value,
		{
			colors: context.colors.isColorSupported,
			depth: Number.POSITIVE_INFINITY,
			maxArrayLength: Number.POSITIVE_INFINITY,
			maxStringLength: Number.POSITIVE_INFINITY,
			breakLength: contentWidth(event.hostName, context) ?? DumpBreakLength,
			sorted: false,
		},
	);

	return [
		...titleLines(event, context),
		...text.split('\n').map((part) => context.line(event.hostName, `${StepIndent}${part}`)),
	];
};

export const logHandlers: LogHandlers = {
	'log': (event, context) => {
		if (isHidden(event.level, context)) {
			return [];
		}

		return messageLines(event.hostName, event.level, event.message, context);
	},

	'log.table': (event, context) => {
		if (isHidden(event.level, context)) {
			return [];
		}

		return formatLogTable(event, context);
	},

	'log.dump': (event, context) => {
		if (isHidden(event.level, context)) {
			return [];
		}

		return formatDump(event, context);
	},

	// Already drawn by `Interaction` as a block of its own; here only without a terminal, where it has no secrets.
	'log.values': (event, context) => {
		if (event.inTerminal) {
			return [];
		}

		return [
			...messageLines(event.hostName, event.level, event.message, context),
			...event.values.map(({ label, value }) => context.line(event.hostName, `${StepIndent}${renderText(label)}=${value}`)),
		];
	},
};
