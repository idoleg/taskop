import type { TaskopText } from 'taskop-shell/errors';

import { createConsoleTheme, DefaultSlowThresholdMs } from '../format/index.ts';
import { renderText } from '../messages/index.ts';
import type { ViewOptions } from '../views/index.ts';

import type { CliEnvironment } from './cli.types.ts';

/** How the views draw on the stdout of this invocation. */
export const stdoutView = ({ stdout }: CliEnvironment): ViewOptions => {
	const terminal = stdout.isTTY ?? false;

	return {
		theme: createConsoleTheme({ colors: terminal, slowThresholdMs: DefaultSlowThresholdMs }),
		columns: terminal ? stdout.columns : undefined,
	};
};

export const writeErrors = (environment: CliEnvironment, errors: readonly TaskopText[]): void => {
	environment.stderr.write(`${errors.map(renderText).join('\n')}\n`);
};
