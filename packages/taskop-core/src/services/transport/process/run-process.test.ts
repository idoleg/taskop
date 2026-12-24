import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runProcess } from './run-process.ts';

describe('runProcess with stdoutFile', () => {
	let directory: string;

	beforeEach(async () => {
		directory = await mkdtemp(path.join(os.tmpdir(), 'taskop-run-process-'));
	});

	afterEach(async () => {
		await rm(directory, { recursive: true, force: true });
	});

	it('replaces the environment with env instead of merging it into the one of taskop', async () => {
		const stdoutFile = path.join(directory, 'stdout');
		const previous = process.env.LC_TASKOP_TEST;

		process.env.LC_TASKOP_TEST = 'leaked';

		try {
			await runProcess('/bin/bash', ['-c', 'printf %s "${LC_TASKOP_TEST-unset}"'], { stdoutFile, env: { PATH: process.env.PATH } });
		} finally {
			if (previous === undefined) {
				delete process.env.LC_TASKOP_TEST;
			} else {
				process.env.LC_TASKOP_TEST = previous;
			}
		}

		expect(await readFile(stdoutFile, 'utf8')).toBe('unset');
	});

	it('keeps only the tail of a long stderr', async () => {
		const result = await runProcess('/bin/bash', ['-c', 'head -c 200000 /dev/zero | tr "\\0" a >&2; printf end >&2'], {
			stdoutFile: path.join(directory, 'stdout'),
		});

		expect(result.stderr).toHaveLength(64 * 1024);
		expect(result.stderr.endsWith('aend')).toBe(true);
	});
});

describe('runProcess stdin', () => {
	it('without input stdin is /dev/null: nothing is written into a process that may exit first', async () => {
		// Node's stdio pipes are sockets, not FIFOs: `-c` tells /dev/null from them
		const result = await runProcess('/bin/bash', ['-c', '[ -c /dev/stdin ] && echo null || echo stream']);

		expect(result.stdout).toBe('null\n');
	});

	it('passes the input to the process', async () => {
		expect((await runProcess('/bin/cat', [], { input: 'hello' })).stdout).toBe('hello');
	});

	it('a process that exits without reading its input: its exit code, not an EPIPE', async () => {
		// larger than the pipe buffer, so the write can't complete before the process is gone
		const result = await runProcess('/bin/bash', ['-c', 'exit 3'], { input: 'x'.repeat(1024 * 1024) });

		expect(result.exitCode).toBe(3);
	});
});
