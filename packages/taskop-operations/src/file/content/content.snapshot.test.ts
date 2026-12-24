import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { fileStateOutput } from '../file-state.fake.ts';
import { file } from '../file.operation.ts';

describe('file.content', () => {
	const Path = '/etc/ssh/sshd_config.d/10-taskop.conf';
	const Config = 'Port 2222\nPasswordAuthentication no\n';
	const options = { path: Path, content: Config, mode: '0600', owner: 'root' };
	const existing = (content: string, stat = '600 root root'): FakeTransport =>
		createFakeTransport().on('sha256sum', { stdout: fileStateOutput(content, stat) });

	it('missing', async () => {
		const snapshot = await snapshotSteps(async (ctx) => file(ctx).content(options));

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/content.missing.snap.txt');
	});

	it('matches', async () => {
		const snapshot = await snapshotSteps(async (ctx) => file(ctx).content(options), { transport: existing(Config) });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/content.matches.snap.txt');
	});

	it('differs, with a backup and validation', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).content({
				...options,
				backup: true,
				validate: async () => {},
			}),
			{ transport: existing('Port 22\n') },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/content.differs.snap.txt');
	});

	it('only the mode differs', async () => {
		const snapshot = await snapshotSteps(async (ctx) => file(ctx).content(options), { transport: existing(Config, '644 root root') });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/content.mode-differs.snap.txt');
	});

	it('failed validation', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).content({
				...options,
				validate: async () => {
					throw new Error('sshd -t failed');
				},
			}),
			{ transport: existing('Port 22\n') },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/content.invalid.snap.txt');
	});

	it('--check', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).content(options),
			{ transport: existing('Port 22\n'), mode: { check: true } },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/content.check.snap.txt');
	});

	it('binary content', async () => {
		const snapshot = await snapshotSteps(async (ctx) => file(ctx).content({ path: '/etc/app.bin', content: 'a\u0000b' }));

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/content.binary.snap.txt');
	});
});
