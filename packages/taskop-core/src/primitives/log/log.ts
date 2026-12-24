import type { TaskopText } from 'taskop-shell/errors';

import { assertContextActive } from '../../context/index.ts';

import type { AnyContext } from '../../context/index.ts';
import type { InteractionContext, LogLevel, LogTableCell, LogTableColumn } from '../../services/index.ts';
import { definePrimitive } from '../define-primitive.ts';
import { maskSecret } from '../secrets/index.ts';

import { toDumpValue } from './dump-value.ts';

// Every text here is a string of user code, shown and logged as is, or a coded text of a library (`TaskopText`).
export interface LogTableOptions<Key extends string> {
	readonly title?: TaskopText;
	readonly columns: readonly LogTableColumn<Key>[];
	// the keys come from `columns` only: a cell of no column, or a column without a cell, is a type error
	readonly rows: readonly Readonly<Record<NoInfer<Key>, LogTableCell>>[];
	// `info` by default
	readonly level?: LogLevel;
}

export interface LogDumpOptions {
	readonly title?: TaskopText;
	// `info` by default: a value dumped while debugging is meant to be seen without `--verbose`
	readonly level?: LogLevel;
}

export type LogApi = Readonly<Record<LogLevel, (message: TaskopText) => void>> & {
	readonly table: <const Key extends string>(options: LogTableOptions<Key>) => void;
	// any value — an object, an array, a Map, an error — shown like `console.log` shows it
	readonly dump: (value: unknown, options?: LogDumpOptions) => void;
	/**
	 * Values to copy (a key pair, a token) as a block under `message`, each on a line of its own. A `secret` one is shown
	 * only in the terminal: the event `log.values` (and so the run log) has it masked, as everything after it. With a
	 * secret and without a terminal — `InteractionRequiredError`; without secrets there the event alone shows them.
	 */
	readonly values: (message: TaskopText, values: readonly LogValueInput[]) => Promise<void>;
};

export interface LogValueInput {
	readonly label: TaskopText;
	readonly value: string;
	readonly secret?: boolean;
}

const interactionContext = (ctx: AnyContext): InteractionContext => {
	if (ctx.kind === 'run') {
		return {};
	}

	if (ctx.kind === 'task') {
		return { hostName: ctx.host.name, taskId: ctx.taskId };
	}

	return { hostName: ctx.host.name };
};

// `values` is drawn by `Interaction`, not by the event: every subscriber of the bus gets the events, the run log among
// them, and `Interaction` is the one way of the core to the user that is not the bus.
export const log = definePrimitive((ctx: AnyContext, { events, masker, interaction }): LogApi => {
	const write = (level: LogLevel) => (message: TaskopText): void => {
		assertContextActive(ctx);
		events.emit({ type: 'log', level, message });
	};

	return {
		debug: write('debug'),
		info: write('info'),
		warn: write('warn'),
		table: ({
			title,
			columns,
			rows,
			level = 'info',
		}): void => {
			assertContextActive(ctx);
			events.emit({ type: 'log.table', level, ...(title === undefined ? {} : { title }), columns, rows });
		},
		dump: (value, { title, level = 'info' } = {}): void => {
			assertContextActive(ctx);
			events.emit({
				type: 'log.dump',
				level,
				...(title === undefined ? {} : { title }),
				value: toDumpValue(value, masker.mask),
			});
		},
		values: async (message, inputs): Promise<void> => {
			assertContextActive(ctx);

			const values = inputs.map(({ label, value, secret = false }) => ({ label, value, secret }));
			const hasSecrets = values.some((value) => value.secret);

			// masked in the event below, and wherever else they may turn up: a command, an error
			values
				.filter((value) => value.secret)
				.forEach((value) => maskSecret(ctx, value.value));

			// without a terminal a secret fails here; plain values are then shown by the event
			if (interaction.isInteractive || hasSecrets) {
				await interaction.showValues({ message, values, context: interactionContext(ctx), signal: ctx.signal });
			}

			events.emit({ type: 'log.values', level: 'info', message, values, inTerminal: interaction.isInteractive });
		},
	};
});
