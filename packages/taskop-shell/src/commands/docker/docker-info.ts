import { Type } from 'typebox';

import { parseJson } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { ProgramNotFound } from '../command.constants.ts';
import { defineCommand } from '../define-command.ts';

import type { DockerDaemon } from './docker.types.ts';

const NoDaemon = 1;

// Only these fields: the whole `{{json .}}` has the proxies of the daemon, with their passwords if any.
const InfoFormat = '{"ServerVersion":{{json .ServerVersion}},"LoggingDriver":{{json .LoggingDriver}},'
	+ '"Driver":{{json .Driver}},"DockerRootDir":{{json .DockerRootDir}}}';

const DockerInfo = Type.Object({
	ServerVersion: Type.String(),
	LoggingDriver: Type.String(),
	Driver: Type.String(),
	DockerRootDir: Type.String(),
});

/** The daemon of docker; `null` without docker, without a running daemon or without access to it. */
export const dockerInfo = defineCommand({
	name: 'docker info',
	readOnly: true,
	exitCodes: [0, NoDaemon, ProgramNotFound],
	build: () => rawShell`docker info --format ${InfoFormat}`,
	parse: ({ stdout, exitCode }): DockerDaemon | null => {
		if (exitCode !== 0) {
			return null;
		}

		const { ServerVersion, LoggingDriver, Driver, DockerRootDir } = parseJson(stdout, DockerInfo);

		return { version: ServerVersion, logDriver: LoggingDriver, storageDriver: Driver, rootDir: DockerRootDir };
	},
});
