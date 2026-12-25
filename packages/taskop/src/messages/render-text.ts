import { isCodedText, isTaskopError } from 'taskop-shell/errors';
import type { CodedText, TaskopText, TextParams } from 'taskop-shell/errors';

import type { CliCode, CliCodes } from './cli-codes.types.ts';
import { CliMessages } from './cli.messages.ts';
import { CoreMessages } from './core.messages.ts';
import { OperationsMessages } from './operations.messages.ts';
import { ShellMessages } from './shell.messages.ts';

type AnyMessage = (params: TextParams, render: (text: TaskopText) => string) => string;

// The catalogs are typed by their own maps; looked up by a code that came as data, any of them takes any params.
const Messages = new Map<string, AnyMessage>(
	Object.entries({ ...ShellMessages, ...CoreMessages, ...OperationsMessages, ...CliMessages }) as [string, AnyMessage][],
);

/** An error as data, as the core puts it into events and results. */
export interface ErrorData {
	readonly name?: string;
	readonly message: string;
	readonly code?: string;
	readonly details?: TextParams;
	readonly cause?: unknown;
}

// a cycle of causes stops here
const MaxCauses = 5;

const renderCoded = ({ code, params }: CodedText): string => {
	const message = Messages.get(code);

	// a code of a newer library than this CLI: its data is still better than nothing
	if (message === undefined) {
		return Object.keys(params).length === 0 ? code : `${code} ${JSON.stringify(params)}`;
	}

	return message(params, renderText);
};

/** Renders a text for display: a string from user code as it is, a coded text by its catalog. */
export const renderText = (text: TaskopText): string => (isCodedText(text) ? renderCoded(text) : text);

// a code without params takes none
type CliParamsArgument<Params> = Record<string, never> extends Params ? [params?: Params] : [params: Params];

/** A text of the CLI itself by its code: the params are checked against `CliCodes`. */
export const cliText = <Code extends CliCode>(code: Code, ...[params]: CliParamsArgument<CliCodes[Code]>): string => (
	renderCoded({ code, params: params ?? {} })
);

const isErrorData = (error: unknown): error is ErrorData => (
	typeof error === 'object' && error !== null && typeof (error as { message?: unknown }).message === 'string'
);

// Coded only with details, as an `TaskopError` has them, or with a code of the catalog: a system error of Node
// (`EACCES`) or of commander has a `code` too, and its message is the text.
const isCodedError = (error: ErrorData): error is ErrorData & { readonly code: string } => (
	error.code !== undefined
	&& ((typeof error.details === 'object' && error.details !== null) || Messages.has(error.code))
);

const renderOne = (error: unknown): string => {
	if (isTaskopError(error)) {
		return renderCoded({ code: error.code, params: error.details });
	}

	if (isErrorData(error)) {
		return isCodedError(error) ? renderCoded({ code: error.code, params: error.details ?? {} }) : error.message;
	}

	return String(error);
};

const causeOf = (error: unknown): unknown => (isErrorData(error) ? error.cause : undefined);

const causeLines = (error: unknown, shown: string): string[] => {
	const lines: string[] = [];
	let cause = causeOf(error);
	let text = shown;
	let depth = 0;

	while (cause !== undefined && depth < MaxCauses) {
		depth += 1;

		const causeText = renderOne(cause);

		// a cause the error already quotes (the message of a failed import in `detail`) is not repeated
		if (!text.includes(causeText)) {
			const name = isErrorData(cause) && cause.name !== undefined ? `${cause.name}: ` : '';

			lines.push(`  caused by ${name}${causeText}`);
			text = `${text}\n${causeText}`;
		}

		cause = causeOf(cause);
	}

	return lines;
};

/**
 * Renders an error, thrown or serialized: a coded one by its catalog, any other by its message,
 * followed by its `cause` chain, one `caused by` line each.
 */
export const renderError = (error: unknown): string => {
	const text = renderOne(error);

	return [text, ...causeLines(error, text)].join('\n');
};
