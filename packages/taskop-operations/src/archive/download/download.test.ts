import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createTransportCommand } from 'taskop-core';
import { createFakeTransport, createLocalTransport, createTestContext } from 'taskop-core/testing';
import { fileContentHash, rawShell, tarArchive, toScript } from 'taskop-shell';
import type { ContentHash, RawShell } from 'taskop-shell';
import { describe, expect, it } from 'vitest';

import { archive } from '../archive.operation.ts';

const archiveCommand = (remotePath: string): RawShell => tarArchive.build({ path: remotePath });

const contentHashCommand = (remotePath: string, exclude: readonly string[] = []): RawShell => (
	fileContentHash.build({ path: remotePath, exclude })
);

const parseContentHash = (stdout: string): ContentHash => fileContentHash.parse({ stdout, stderr: '', exitCode: 0 }, { path: '/' });

const createTarGz = async (directory: string): Promise<Buffer> => {
	const sourceDirectory = path.join(directory, 'source');
	const archivePath = path.join(directory, 'fixture.tar.gz');

	await mkdir(sourceDirectory, { recursive: true });
	await writeFile(path.join(sourceDirectory, 'file.txt'), 'archive contents');
	execFileSync('tar', ['-czf', archivePath, '-C', sourceDirectory, '--', 'file.txt']);

	return readFile(archivePath);
};

describe('archive.download', () => {
	it('downloads, validates and returns a gzipped archive with exclude arguments', async () => {
		const directory = await mkdtemp(path.join(os.tmpdir(), 'taskop-archive-'));
		const content = await createTarGz(directory);
		const localPath = path.join(directory, 'backup.tar.gz');
		const transport = createFakeTransport()
			.on('du -sb', { stdout: '1234\t/var/lib/app\n' })
			.on('tar --warning=no-file-changed', { stdoutBuffer: content, stderr: 'tar: file changed as we read it\n' });
		const { ctx, events } = createTestContext({ transport, localTransport: createLocalTransport(), hostName: 'web1' });

		try {
			const result = await archive(ctx).download({ path: '/var/lib/app', localPath, exclude: ['*.cache', 'secrets'] });

			expect(result).toMatchObject({ status: 'changed', bytes: content.length });
			expect(result.sha256).toMatch(/^[a-f0-9]{64}$/);
			expect(await readFile(localPath)).toEqual(content);
			expect(transport.calls.find((call) => call.kind === 'download')?.text)
				.toContain(`--exclude '*.cache' --exclude secrets`);
			expect(transport.calls.find((call) => call.kind === 'download')?.text)
				.toMatch(/\[ "\$code" -eq 1 \]/);
			expect(events.find((event) => event.type === 'command.started' && !event.readOnly))
				.toMatchObject({ name: 'download /var/lib/app → backup.tar.gz' });
			expect(events.some((event) => (
				event.type === 'command.output' && event.stream === 'stderr' && event.line.includes('file changed')
			)))
				.toBe(true);
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	it('keeps the previous archive and leaves no temporary file when local validation fails', async () => {
		const directory = await mkdtemp(path.join(os.tmpdir(), 'taskop-archive-'));
		const localPath = path.join(directory, 'backup.tar.gz');
		const transport = createFakeTransport()
			.on('du -sb', { stdout: '4\t/var/lib/app\n' })
			.on('tar --warning=no-file-changed', { stdoutBuffer: Buffer.from('not a tar archive') });
		const { ctx } = createTestContext({ transport, localTransport: createLocalTransport(), hostName: 'web1' });

		try {
			await writeFile(localPath, 'previous backup');
			await expect(archive(ctx).download({ path: '/var/lib/app', localPath })).rejects.toThrow();
			expect(await readFile(localPath, 'utf8')).toBe('previous backup');
			expect(await readdir(directory)).toEqual(['backup.tar.gz']);
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	it.each([
		{ tarExitCode: 1, exitCode: 0, stderr: 'files changed while being archived' },
		{ tarExitCode: 2, exitCode: 2, stderr: '' },
	])('turns tar exit code $tarExitCode into $exitCode', async ({ tarExitCode, exitCode, stderr }) => {
		const directory = await mkdtemp(path.join(os.tmpdir(), 'taskop-archive-'));
		// a stub instead of tar: GNU `--warning` is not in bsdtar, and the exit code is what is tested
		const command = rawShell`tar() { printf archive; return ${tarExitCode}; }; ${archiveCommand('/var/lib/app')}`;

		try {
			const result = await createLocalTransport().download(createTransportCommand(command), path.join(directory, 'backup.tar.gz'));

			expect(result.exitCode).toBe(exitCode);
			expect(result.stderr).toContain(stderr);
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	it.each(['/', '', '.', '/var/..'])('refuses to archive %j', (remotePath) => {
		expect(() => archiveCommand(remotePath))
			.toThrow(expect.objectContaining({ code: 'shell.archive.invalid-path', details: { path: remotePath } }));
	});

	it('logs the remote size but does not download in check mode', async () => {
		const directory = await mkdtemp(path.join(os.tmpdir(), 'taskop-archive-'));
		const localPath = path.join(directory, 'backup.tar.gz');
		const transport = createFakeTransport().on('du -sb', { stdout: '1234\t/var/lib/app\n' });
		const { ctx, events } = createTestContext({ transport, hostName: 'web1', mode: { check: true } });

		try {
			expect(await archive(ctx).download({ path: '/var/lib/app', localPath })).toMatchObject({ status: 'would-change' });
			expect(transport.calls.some((call) => call.kind === 'download')).toBe(false);
			expect(events).toContainEqual(expect.objectContaining({
				type: 'log',
				message: { code: 'operations.archive.size', params: { path: '/var/lib/app', bytes: 1234 } },
			}));
			await expect(readFile(localPath)).rejects.toMatchObject({ code: 'ENOENT' });
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	it('hashContent: the files on the host are hashed before the download, also in check mode', async () => {
		const hash = 'a'.repeat(64);
		const transport = createFakeTransport()
			.on('du -sb', { stdout: '1234\t/var/lib/app\n' })
			.on('xargs -0 -r sha256sum', { stdout: `${hash}\n3\n` });
		const { ctx, events } = createTestContext({ transport, hostName: 'web1', mode: { check: true } });

		expect(await archive(ctx).download({ path: '/var/lib/app', localPath: '/tmp/unused.tar.gz', hashContent: true }))
			.toMatchObject({ status: 'would-change', content: { sha256: hash, files: 3 } });
		expect(events).toContainEqual(expect.objectContaining({
			type: 'log',
			message: { code: 'operations.archive.content-hash', params: { path: '/var/lib/app', files: 3, sha256: hash } },
		}));
		expect(events.some((event) => event.type === 'command.started' && event.name === 'content hash')).toBe(true);
	});

	it('hashContent: an unexpected output of the hash command fails', async () => {
		const transport = createFakeTransport()
			.on('du -sb', { stdout: '1234\t/var/lib/app\n' })
			.on('xargs -0 -r sha256sum', { stdout: 'oops\n' });
		const { ctx } = createTestContext({ transport, hostName: 'web1', mode: { check: true } });

		await expect(archive(ctx).download({ path: '/var/lib/app', localPath: '/tmp/unused.tar.gz', hashContent: true }))
			.rejects.toMatchObject({ code: 'shell.output.no-sha256', details: { command: 'content hash', hostName: 'web1' } });
	});
});

// The manifest the command hashes, built independently: `<sha256>  <path>` per file, paths sorted as bytes.
const expectedContentHash = async (directory: string, files: readonly string[]): Promise<string> => {
	const lines = await Promise.all(files
		.toSorted((first, second) => Buffer.compare(Buffer.from(first), Buffer.from(second)))
		.map(async (file) => `${createHash('sha256').update(await readFile(path.join(directory, file))).digest('hex')}  ${file}\n`));

	return createHash('sha256').update(lines.join('')).digest('hex');
};

describe('contentHashCommand', () => {
	it('reads a name that starts with `-` as a path, not as an action of find', async () => {
		const directory = await mkdtemp(path.join(os.tmpdir(), 'taskop-content-hash-'));

		try {
			await mkdir(path.join(directory, '-delete'));
			await writeFile(path.join(directory, '-delete', 'inside.txt'), 'inside');
			await writeFile(path.join(directory, 'neighbour.txt'), 'neighbour');

			const script = toScript(contentHashCommand(path.join(directory, '-delete')));
			const stdout = execFileSync('bash', ['-c', script], { encoding: 'utf8' });

			expect(parseContentHash(stdout)).toEqual({
				sha256: await expectedContentHash(directory, ['-delete/inside.txt']),
				files: 1,
			});
			expect((await readdir(directory)).toSorted()).toEqual(['-delete', 'neighbour.txt']);
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	it('hashes the regular files by their archive paths, without symlinks and the excluded ones', async () => {
		const directory = await mkdtemp(path.join(os.tmpdir(), 'taskop-content-hash-'));
		const write = async (file: string, content: string): Promise<void> => {
			await mkdir(path.dirname(path.join(directory, file)), { recursive: true });
			await writeFile(path.join(directory, file), content);
		};

		try {
			await write('app/b.txt', 'b');
			await write('app/A.txt', 'A');
			await write('app/data/rows.csv', '1,2\n');
			await write('app/cache/blob', 'skip');
			await write('app/data/tmp/x.log', 'skip');
			await write('app/note.cache', 'skip');
			await symlink('/etc/hosts', path.join(directory, 'app', 'hosts'));

			const run = (exclude: readonly string[]): string => execFileSync(
				'bash',
				['-c', `set -euo pipefail; ${toScript(contentHashCommand(path.join(directory, 'app'), exclude))}`],
				{ encoding: 'utf8' },
			);

			expect(parseContentHash(run(['cache', '*.cache', 'data/tmp']))).toEqual({
				sha256: await expectedContentHash(directory, ['app/A.txt', 'app/b.txt', 'app/data/rows.csv']),
				files: 3,
			});
			expect(parseContentHash(run([]))?.files).toBe(6);
			// a pattern from the archived directory itself, as tar matches it
			expect(parseContentHash(run(['app/cache']))).toEqual(parseContentHash(run(['cache'])));
			expect(parseContentHash(run(['*/cache']))).toEqual(parseContentHash(run(['cache'])));

			const singleFile = execFileSync('bash', ['-c', toScript(contentHashCommand(path.join(directory, 'app', 'b.txt')))], {
				encoding: 'utf8',
			});

			expect(parseContentHash(singleFile)).toEqual({
				sha256: await expectedContentHash(path.join(directory, 'app'), ['b.txt']),
				files: 1,
			});
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});
});
