import { rawShell } from '../../shell/index.ts';

import { ProgramNotFound } from '../command.constants.ts';
import { singleValue } from '../command.utils.ts';
import { defineCommand } from '../define-command.ts';

const NoComposePlugin = 1;

/** The version of compose: `5.6.0`, without `v`; `null` without docker or its compose plugin. */
export const dockerComposeVersion = defineCommand({
	name: 'docker compose version',
	readOnly: true,
	exitCodes: [0, NoComposePlugin, ProgramNotFound],
	build: () => rawShell`docker compose version --short`,
	parse: ({ stdout, exitCode }): string | null => {
		if (exitCode !== 0) {
			return null;
		}

		const version = singleValue(stdout, exitCode);

		return version === null ? null : version.replace(/^v/, '');
	},
});
