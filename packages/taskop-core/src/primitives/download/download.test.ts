import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { rawShell } from 'taskop-shell';
import { describe, expect, it } from 'vitest';

import { PreflightMutationError } from '../../execution/index.ts';
import { createTestContext } from '../../runner/testing/context.fake.ts';
import { createFakeTransport } from '../../services/transport/transport.fake.ts';

import { download } from './download.ts';

describe('download', () => {
	it('writes binary stdout atomically and returns its byte count and hash without stdout events', async () => {
		const directory = await mkdtemp(path.join(os.tmpdir(), 'taskop-download-'));
		const localPath = path.join(directory, 'nested', 'archive.tar.gz');
		const content = Buffer.from([0, 10, 13, 128, 255]);
		const transport = createFakeTransport().on('tar', { stdoutBuffer: content, stderr: 'tar warning\n' });
		const { ctx, events } = createTestContext({ transport, hostName: 'web1' });

		try {
			const result = await download(ctx, { command: rawShell`tar -czf - data`, localPath });

			expect(result).toMatchObject({ status: 'changed', changed: true, bytes: content.length });
			expect(result.sha256).toMatch(/^[a-f0-9]{64}$/);
			expect(await readFile(localPath)).toEqual(content);
			expect(await readdir(path.dirname(localPath))).toEqual(['archive.tar.gz']);
			expect(events.filter((event) => event.type === 'command.output')).toMatchObject([
				{ stream: 'stderr', line: 'tar warning' },
			]);
			expect(transport.calls).toContainEqual({
				kind: 'download',
				text: 'tar -czf - data',
				script: 'tar -czf - data',
				localPath: expect.stringMatching(/archive\.tar\.gz\.[a-f0-9]{8}\.part$/),
			});
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	it('removes the temporary file when the remote command fails', async () => {
		const directory = await mkdtemp(path.join(os.tmpdir(), 'taskop-download-'));
		const localPath = path.join(directory, 'archive.tar.gz');
		const transport = createFakeTransport().on('tar', { exitCode: 2, stdoutBuffer: Buffer.from('partial'), stderr: 'tar failed' });
		const { ctx } = createTestContext({ transport, hostName: 'web1' });

		try {
			await writeFile(localPath, 'original');
			await expect(download(ctx, { command: rawShell`tar -czf - data`, localPath })).rejects
				.toMatchObject({ code: 'core.command.failed', details: { stderrTail: 'tar failed' } });
			expect(await readFile(localPath, 'utf8')).toBe('original');
			expect(await readdir(directory)).toEqual(['archive.tar.gz']);
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	it('validates the temporary file before replacing the original', async () => {
		const directory = await mkdtemp(path.join(os.tmpdir(), 'taskop-download-'));
		const localPath = path.join(directory, 'archive.tar.gz');
		const transport = createFakeTransport().on('tar', { stdoutBuffer: Buffer.from('broken') });
		const { ctx } = createTestContext({ transport, hostName: 'web1' });
		const validated: string[] = [];

		try {
			await writeFile(localPath, 'original');
			await expect(download(ctx, {
				command: rawShell`tar -czf - data`,
				localPath,
				validate: async (temporaryPath) => {
					validated.push(await readFile(temporaryPath, 'utf8'));
					throw new Error('not an archive');
				},
			})).rejects.toThrow('not an archive');
			expect(validated).toEqual(['broken']);
			expect(await readFile(localPath, 'utf8')).toBe('original');
			expect(await readdir(directory)).toEqual(['archive.tar.gz']);
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	it('removes the temporary file when the run is aborted during the transfer', async () => {
		const directory = await mkdtemp(path.join(os.tmpdir(), 'taskop-download-'));
		const localPath = path.join(directory, 'archive.tar.gz');
		const controller = new AbortController();
		const transport = createFakeTransport().on('tar', () => {
			controller.abort();

			return { exitCode: null, stopReason: 'aborted', stdoutBuffer: Buffer.from('partial') };
		});
		const { ctx } = createTestContext({ transport, hostName: 'web1', signal: controller.signal });

		try {
			await expect(download(ctx, { command: rawShell`tar -czf - data`, localPath })).rejects.toThrow();
			expect(await readdir(directory)).toEqual([]);
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	it('does not write anything in check mode', async () => {
		const directory = await mkdtemp(path.join(os.tmpdir(), 'taskop-download-'));
		const localPath = path.join(directory, 'archive.tar.gz');
		const transport = createFakeTransport().on('tar', { stdoutBuffer: Buffer.from('archive') });
		const { ctx } = createTestContext({ transport, hostName: 'web1', mode: { check: true } });

		try {
			expect(await download(ctx, { command: rawShell`tar -czf - data`, localPath })).toMatchObject({ status: 'would-change' });
			expect(await readdir(directory)).toEqual([]);
			expect(transport.calls).toEqual([]);
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	it('a preflight context is a type error, and JS callers get PreflightMutationError', async () => {
		const transport = createFakeTransport();
		const { ctx } = createTestContext({ kind: 'preflight', transport });

		// @ts-expect-error download writes, so it takes only a ChangeContext
		await expect(download(ctx, { command: rawShell`tar -czf - data`, localPath: '/tmp/never' }))
			.rejects.toThrow(PreflightMutationError);
		expect(transport.calls).toEqual([]);
	});
});
