import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

import { createFakeTransport, createLocalTransport, snapshotSteps } from 'taskop-core/testing';
import { fixture } from 'taskop-shell/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { archive } from '../archive.operation.ts';

// A tar.gz with one file, the same bytes on every machine: `tar` would put in the time, the owner and its own gzip header,
// and the operation checks the archive with the local tar before putting it in place.
const createTarGz = (name: string, text: string): Buffer => {
	const body = Buffer.from(text);
	const header = Buffer.alloc(512);
	const field = (offset: number, length: number, value: string): void => {
		header.write(value, offset, length, 'ascii');
	};

	field(0, 100, name);
	field(100, 8, '0000644\0');
	field(108, 8, '0000000\0');
	field(116, 8, '0000000\0');
	field(124, 12, `${body.length.toString(8).padStart(11, '0')}\0`);
	field(136, 12, '00000000000\0');
	// the checksum is counted with its own field as spaces
	field(148, 8, '        ');
	field(156, 1, '0');
	field(257, 8, 'ustar\u000000');

	const checksum = header.reduce((sum, byte) => sum + byte, 0);

	field(148, 8, `${checksum.toString(8).padStart(6, '0')}\0 `);

	const tar = Buffer.concat([header, body, Buffer.alloc((512 - (body.length % 512)) % 512), Buffer.alloc(1024)]);
	const gzip = gzipSync(tar);

	// the OS byte of the gzip header depends on the build of zlib
	gzip[9] = 3;

	return gzip;
};

describe('archive.download', () => {
	const content = createTarGz('app/file.txt', 'archive contents');
	let directory = '';

	beforeAll(async () => {
		directory = await mkdtemp(path.join(os.tmpdir(), 'taskop-archive-snapshot-'));
	});

	afterAll(async () => {
		await rm(directory, { recursive: true, force: true });
	});

	const host = (): ReturnType<typeof createFakeTransport> => createFakeTransport()
		.on('du -sb', { stdout: fixture('du/size.directory') })
		.on('xargs -0 -r sha256sum', { stdout: fixture('file/content-hash.directory') });

	it('downloads', async () => {
		const transport = host().on('tar --warning=no-file-changed', { stdoutBuffer: content });
		const snapshot = await snapshotSteps(
			async (ctx) => archive(ctx).download({
				path: '/srv/app',
				localPath: path.join(directory, 'backup.tar.gz'),
				exclude: ['*.cache'],
				hashContent: true,
			}),
			{ transport, localTransport: createLocalTransport(), rootDirectory: directory },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/download.snap.txt');
	});

	it('not an archive', async () => {
		const transport = host().on('tar --warning=no-file-changed', { stdoutBuffer: Buffer.from('not a tar archive') });
		// GNU tar and bsdtar reject it with different codes and messages: the snapshot takes one recorded answer, and
		// download.test.ts checks that the real local tar rejects it
		const localTransport = createFakeTransport().on('tar -tzf', { exitCode: 2, stderr: fixture('tar/check.not-gzip') });
		const snapshot = await snapshotSteps(
			async (ctx) => archive(ctx).download({ path: '/srv/app', localPath: path.join(directory, 'broken.tar.gz') }),
			{ transport, localTransport, rootDirectory: directory },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/download.invalid.snap.txt');
	});

	it('--check', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => archive(ctx).download({ path: '/srv/app', localPath: path.join(directory, 'unused.tar.gz'), hashContent: true }),
			{ transport: host(), rootDirectory: directory, mode: { check: true } },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/download.check.snap.txt');
	});
});
