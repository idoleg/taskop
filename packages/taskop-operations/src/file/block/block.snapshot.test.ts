import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { answerFile } from '../file-state.fake.ts';
import { file } from '../file.operation.ts';

describe('file.block', () => {
	const KeysPath = '/home/deploy/.ssh/authorized_keys';
	const Keys = 'ssh-ed25519 AAAA manual\n';
	const Block = '# BEGIN taskop: ci\nssh-ed25519 BBBB ci\n# END taskop: ci\n';
	const keys = (content: string): FakeTransport =>
		answerFile(createFakeTransport(), content, '600 deploy deploy');

	it('appends', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).block({ path: KeysPath, name: 'ci', content: 'ssh-ed25519 BBBB ci' }),
			{ transport: keys(Keys) },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/block.appends.snap.txt');
	});

	it('matches', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).block({ path: KeysPath, name: 'ci', content: 'ssh-ed25519 BBBB ci\n' }),
			{ transport: keys(`${Keys}${Block}`) },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/block.matches.snap.txt');
	});

	it('replaces', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).block({ path: KeysPath, name: 'ci', content: 'ssh-ed25519 CCCC ci' }),
			{ transport: keys(`${Block}${Keys}`) },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/block.replaces.snap.txt');
	});

	it('absent', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).block({ path: KeysPath, name: 'ci', state: 'absent' }),
			{ transport: keys(`${Block}${Keys}`) },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/block.absent.snap.txt');
	});

	it('--check', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).block({ path: KeysPath, name: 'ci', content: 'ssh-ed25519 BBBB ci' }),
			{ transport: keys(Keys), mode: { check: true } },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/block.check.snap.txt');
	});
});
