import { Socket } from 'node:net';
import { PassThrough } from 'node:stream';

import { describe, expect, it } from 'vitest';

import type { ExitCliOptions } from './exit-cli.ts';
import { exitIfHanging, stdioResources } from './exit-cli.ts';

interface ExitResult {
	readonly stderr: string;
	readonly exits: readonly number[];
}

type ResourceOptions = Pick<ExitCliOptions, 'getActiveResourcesInfo' | 'ownResources'>;

// the whole process, with a real timer left by a task, is checked in `main.test.ts`
const exitWith = async (exitCode: number, options: ResourceOptions): Promise<ExitResult> => {
	const stderr: string[] = [];
	const exits: number[] = [];

	await exitIfHanging(
		exitCode,
		{
			...options,
			stderr: { write: (text) => stderr.push(text) },
			exit: (code) => {
				exits.push(code);
			},
		},
	);

	return { stderr: stderr.join(''), exits };
};

describe('exitIfHanging', () => {
	it('without anything besides stdio: no warning, the process ends by itself', async () => {
		const { stderr, exits } = await exitWith(
			1,
			{ ownResources: ['TTYWrap', 'PipeWrap'], getActiveResourcesInfo: () => ['PipeWrap', 'TTYWrap'] },
		);

		expect(stderr).toBe('');
		expect(exits).toEqual([]);
	});

	it('a resource left: a warning with the types and their counts, then the exit with the code of the run', async () => {
		const { stderr, exits } = await exitWith(
			3,
			{
				ownResources: ['PipeWrap'],
				getActiveResourcesInfo: () => ['PipeWrap', 'Timeout', 'PipeWrap', 'Timeout', 'TCPSocketWrap'],
			},
		);

		expect(stderr).toBe(
			'The run is over, but the process is still held by Timeout ×2, PipeWrap, TCPSocketWrap: a timer or a connection '
			+ 'a task did not close. Exiting with the code of the run.\n',
		);
		expect(exits).toEqual([3]);
	});

	it('stdio: a TTY is `TTYWrap`, a pipe `PipeWrap`, a file nothing', () => {
		const tty = Object.assign(new Socket(), { isTTY: true });

		expect(stdioResources([tty, new Socket(), new PassThrough()])).toEqual(['TTYWrap', 'PipeWrap']);
	});
});
