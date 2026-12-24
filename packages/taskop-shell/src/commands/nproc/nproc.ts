import { rawShell } from '../../shell/index.ts';

import { ProgramNotFound } from '../command.constants.ts';
import { outputNumber, singleValue } from '../command.utils.ts';
import { defineCommand } from '../define-command.ts';

/** The number of CPUs available to processes; `null` without nproc. */
export const nproc = defineCommand({
	name: 'nproc',
	readOnly: true,
	exitCodes: [0, ProgramNotFound],
	build: () => rawShell`nproc`,
	parse: ({ stdout, exitCode }): number | null => {
		const value = singleValue(stdout, exitCode);

		return value === null ? null : outputNumber(value, 'nproc');
	},
});
