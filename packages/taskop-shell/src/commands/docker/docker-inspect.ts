import { Type } from 'typebox';

import { knownValue, parseJson } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

import type { ContainerHealth, ContainerState, ContainerStatus } from './docker.types.ts';

// Only the name and the state: `{{json .}}` holds `Env`, secrets included.
const InspectFormat = '{"Name":{{json .Name}},"State":{{json .State}}}';

const InspectedContainer = Type.Object({
	Name: Type.String(),
	State: Type.Object({
		Status: Type.String(),
		Health: Type.Optional(Type.Object({ Status: Type.String() })),
	}),
});

const Statuses: readonly Exclude<ContainerStatus, 'unknown'>[] = [
	'created',
	'dead',
	'exited',
	'paused',
	'removing',
	'restarting',
	'running',
];

const Healths: readonly Exclude<ContainerHealth, 'none' | 'unknown'>[] = ['healthy', 'starting', 'unhealthy'];

/**
 * State of the given containers. A missing container is left out: `docker inspect` fails with code 1,
 * but still prints the others.
 */
export const dockerInspect = defineCommand({
	name: 'docker inspect',
	readOnly: true,
	exitCodes: [0, 1],
	build: (names: readonly string[]) => rawShell`docker inspect --format ${InspectFormat} -- ${names}`,
	parse: ({ stdout }): ContainerState[] => (
		parseJson(stdout, InspectedContainer, { lines: true })
			.map(({ Name, State }) => ({
				name: Name.replace(/^\//, ''),
				status: knownValue(State.Status, Statuses),
				health: State.Health ? knownValue(State.Health.Status, Healths) : 'none',
			}))
	),
});
