import { Type } from 'typebox';

import { parseJson } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

import type { RunningContainer } from './docker.types.ts';

const PsRow = Type.Object({ Names: Type.String(), Status: Type.String() });

/** The running containers. */
export const dockerPs = defineCommand({
	name: 'docker ps',
	readOnly: true,
	build: () => rawShell`docker ps --format ${'{{json .}}'}`,
	parse: ({ stdout }): RunningContainer[] => (
		parseJson(stdout, PsRow, { lines: true })
			.map(({ Names, Status }) => ({ name: Names, status: Status }))
	),
});
