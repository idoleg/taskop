import { OutputFormatError, outputLines } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

import { RebootRequiredPackagesPath, RebootRequiredPath } from './reboot.constants.ts';
import type { RebootRequiredFile } from './reboot.types.ts';

/** The mark of Debian that the host needs a reboot and the packages that set it. */
export const rebootRequiredFile = defineCommand({
	name: 'reboot-required',
	readOnly: true,
	signature: `if [ -e ${RebootRequiredPath}`,
	build: () => rawShell`
if [ -e ${RebootRequiredPath} ]; then echo required; else echo not-required; fi
if [ -r ${RebootRequiredPackagesPath} ]; then cat ${RebootRequiredPackagesPath}; fi`,
	// the mark, then a package per line
	parse: ({ stdout }): RebootRequiredFile => {
		const [mark, ...packages] = outputLines(stdout).map((line) => line.trim());

		if (mark !== 'required' && mark !== 'not-required') {
			throw new OutputFormatError('shell.output.no-reboot-mark', {});
		}

		return { required: mark === 'required', packages: [...new Set(packages)] };
	},
});
