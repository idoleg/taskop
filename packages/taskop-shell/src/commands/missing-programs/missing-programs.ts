import { outputLines } from '../../output/index.ts';
import { rawShell, ShellArgumentError } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

// A name, not a path or an expression: it is looked up in PATH.
const ProgramNamePattern = /^[\w.+-]+$/;

const assertProgramNames = (names: readonly string[]): void => {
	const invalid = names.filter((name) => !ProgramNamePattern.test(name));

	if (invalid.length > 0) {
		throw new ShellArgumentError('shell.programs.invalid-names', { names: invalid });
	}
};

/**
 * Asks the host which of the programs are not in PATH and gives the missing ones.
 * With `become` PATH is the one of sudo, as for every command of the run.
 */
export const missingPrograms = defineCommand({
	name: 'missing programs',
	readOnly: true,
	quiet: true,
	signature: 'for program in',
	build: (names: readonly string[]) => {
		assertProgramNames(names);

		return rawShell`for program in ${names}; do command -v "$program" > /dev/null 2>&1 || printf '%s\\n' "$program"; done`;
	},
	parse: ({ stdout }) => outputLines(stdout).map((line) => line.trim()),
});
