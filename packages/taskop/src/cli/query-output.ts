import { createSpinner } from '../reporters/index.ts';
import type { ViewOptions } from '../views/index.ts';

import type { CliEnvironment } from './cli.types.ts';

export interface QueryOutput {
	// a block of the answer above the spinner line; blocks are separated by an empty line
	writeBlock: (lines: readonly string[]) => void;
}

/**
 * Runs a query with a spinner on stdout while it waits; the blocks written meanwhile go above the spinner line.
 * Without a TTY there is no spinner and the blocks go to stdout as they are. Errors go to stderr after it returns:
 * written while the spinner is drawn, they would mix with its line.
 */
export const withQueryOutput = async <Result>(
	environment: CliEnvironment,
	{ theme }: ViewOptions,
	text: string,
	query: (output: QueryOutput) => Promise<Result>,
): Promise<Result> => {
	const spinner = environment.stdout.isTTY
		? createSpinner<string>({ output: environment.stdout, text: (current) => ({ text: current }), paintFrame: theme.spinnerFrame })
		: undefined;
	let blocks = 0;

	const writeBlock = (lines: readonly string[]): void => {
		const text = `${blocks > 0 ? '\n' : ''}${lines.join('\n')}\n`;

		blocks += 1;

		if (spinner) {
			spinner.write(text);
		} else {
			environment.stdout.write(text);
		}
	};

	spinner?.update(text);

	try {
		return await query({ writeBlock });
	} finally {
		spinner?.stop();
	}
};
