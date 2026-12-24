import { parseKeyValue } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

import type { OsRelease } from './os-release.types.ts';

const NoFile = 1;

/** `/etc/os-release`: what the system is; `null` without the file. A missing key is an empty string. */
export const osRelease = defineCommand({
	name: 'os-release',
	readOnly: true,
	signature: 'cat /etc/os-release',
	exitCodes: [0, NoFile],
	build: () => rawShell`cat /etc/os-release`,
	parse: ({ stdout, exitCode }): OsRelease | null => {
		if (exitCode === NoFile) {
			return null;
		}

		const values = parseKeyValue(stdout);

		return {
			id: values.get('ID') ?? '',
			versionId: values.get('VERSION_ID') ?? '',
			versionCodename: values.get('VERSION_CODENAME') ?? '',
			prettyName: values.get('PRETTY_NAME') ?? '',
		};
	},
});
