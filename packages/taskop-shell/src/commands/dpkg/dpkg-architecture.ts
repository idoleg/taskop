import { rawShell } from '../../shell/index.ts';

import { ProgramNotFound } from '../command.constants.ts';
import { singleValue } from '../command.utils.ts';
import { defineCommand } from '../define-command.ts';

/** The architecture as dpkg names it (`arm64`, `amd64`), as apt repositories use it; `null` without dpkg. */
export const dpkgArchitecture = defineCommand({
	name: 'dpkg --print-architecture',
	readOnly: true,
	exitCodes: [0, ProgramNotFound],
	build: () => rawShell`dpkg --print-architecture`,
	parse: ({ stdout, exitCode }) => singleValue(stdout, exitCode),
});
