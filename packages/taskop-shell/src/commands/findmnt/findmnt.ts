import { Type } from 'typebox';

import { OutputFormatError, parseJson } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { ProgramNotFound } from '../command.constants.ts';
import { defineCommand } from '../define-command.ts';

import type { Mount } from './findmnt.types.ts';

const NotFound = 1;

const FindmntOutput = Type.Object({
	filesystems: Type.Array(Type.Object({ source: Type.String(), fstype: Type.String(), options: Type.String() })),
});

/** The filesystem a path is on; `null` without findmnt. */
export const findmnt = defineCommand({
	name: 'findmnt',
	readOnly: true,
	exitCodes: [0, NotFound, ProgramNotFound],
	build: (path: string) => rawShell`findmnt -J -o SOURCE,FSTYPE,OPTIONS --target ${path}`,
	parse: ({ stdout, exitCode }): Mount | null => {
		if (exitCode !== 0) {
			return null;
		}

		const filesystem = parseJson(stdout, FindmntOutput).filesystems.at(0);

		if (filesystem === undefined) {
			throw new OutputFormatError('shell.output.no-filesystem', {});
		}

		return { source: filesystem.source, fsType: filesystem.fstype, options: filesystem.options.split(',') };
	},
});
