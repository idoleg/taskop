import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { RawShell, rawShell } from 'taskop-shell';
import type { CommandValue } from 'taskop-shell';
import { describe, expect, it } from 'vitest';

import { createRemoteCommand } from './remote-command.ts';
import type { RemoteCommand } from './remote-command.ts';
import { createFakeTransport } from './transport.fake.ts';

const command = (strings: TemplateStringsArray, ...values: readonly CommandValue[]): RemoteCommand => (
	createRemoteCommand(rawShell(strings, ...values))
);

describe('createFakeTransport', () => {
	it('downloads binary stdout to a file and records the call', async () => {
		const directory = await mkdtemp(path.join(os.tmpdir(), 'taskop-fake-download-'));
		const localPath = path.join(directory, 'archive.tar.gz');
		const content = Buffer.from([0, 1, 10, 13, 128, 255]);
		const transport = createFakeTransport().on('tar', { stdoutBuffer: content, stderr: 'tar warning\n' });
		const stderr: string[] = [];

		try {
			const result = await transport.download(new RawShell('tar -czf - data', false), localPath, {
				onLine: (_stream, line) => stderr.push(line),
			});

			expect(await readFile(localPath)).toEqual(content);
			expect(result).toMatchObject({ bytes: content.length, exitCode: 0, stderr: 'tar warning\n' });
			expect(result.sha256).toMatch(/^[a-f0-9]{64}$/);
			expect(stderr).toEqual(['tar warning']);
			expect(transport.calls).toContainEqual({ kind: 'download', script: 'tar -czf - data', localPath });
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	it('downloads a text stdout when the rule has no stdoutBuffer', async () => {
		const directory = await mkdtemp(path.join(os.tmpdir(), 'taskop-fake-download-'));
		const localPath = path.join(directory, 'dump.sql');
		const transport = createFakeTransport().on('pg_dump', { stdout: 'CREATE TABLE t ();\n' });

		try {
			await transport.download(new RawShell('pg_dump app', false), localPath);

			expect(await readFile(localPath, 'utf8')).toBe('CREATE TABLE t ();\n');
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	it('records commands and answers with the first matching rule', async () => {
		const transport = createFakeTransport()
			.on('dpkg-query', { exitCode: 1, stderr: 'no packages found' })
			.on(/^cat /, (script) => ({ stdout: `contents of ${script.slice(4)}` }))
			.on('cat', { stdout: 'never used' });

		await expect(transport.exec(command`dpkg-query -W ${'ufw'}`)).resolves.toEqual({
			exitCode: 1,
			stdout: '',
			stderr: 'no packages found',
		});
		await expect(transport.exec(command`cat ${'/etc/hosts'}`)).resolves.toMatchObject({ stdout: 'contents of /etc/hosts' });
		await expect(transport.exec(command`uptime`)).resolves.toEqual({ exitCode: 0, stdout: '', stderr: '' });
		expect(transport.scripts()).toEqual(['dpkg-query -W ufw', 'cat /etc/hosts', 'uptime']);
	});

	it('streams the answer line by line', async () => {
		const lines: string[] = [];
		const transport = createFakeTransport().on('apt-get', { stdout: 'Reading\nDone', stderr: 'warning\n' });

		await transport.exec(command`apt-get install -y ufw`, { onLine: (stream, line) => lines.push(`${stream}: ${line}`) });

		expect(lines).toEqual(['stdout: Reading', 'stdout: Done', 'stderr: warning']);
	});

	it('can answer like a stopped process', async () => {
		const transport = createFakeTransport().on('sleep', { exitCode: null, stopReason: 'timeout' });

		await expect(transport.exec(command`sleep 100`)).resolves.toMatchObject({ exitCode: null, stopReason: 'timeout' });
		await expect(transport.exec(command`uptime`, { signal: AbortSignal.abort() })).resolves.toMatchObject({ stopReason: 'aborted' });
		// an aborted command never starts, like with the real transports
		expect(transport.scripts()).toEqual(['sleep 100']);
	});

	it('records sync calls and answers with the configured changes', async () => {
		const transport = createFakeTransport().setSyncChanges(['<f+++++++++ dump.sql']);

		await expect(transport.sync('./dumps', '/root/dumps', { delete: true })).resolves.toEqual({ changes: ['<f+++++++++ dump.sql'] });
		expect(transport.calls).toEqual([
			{ kind: 'sync', localDirectory: './dumps', remoteDirectory: '/root/dumps', options: { delete: true } },
		]);
	});

	it('remembers that it was closed', async () => {
		const transport = createFakeTransport();

		expect(transport.isClosed()).toBe(false);
		await transport.close();
		expect(transport.isClosed()).toBe(true);
	});
});
