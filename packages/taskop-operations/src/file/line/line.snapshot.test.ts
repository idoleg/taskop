import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { answerFile } from '../file-state.fake.ts';
import { file } from '../file.operation.ts';

describe('file.line', () => {
	const ConfigTxt = '[all]\narm_64bit=1\n';
	const configTxt = (): FakeTransport => answerFile(createFakeTransport(), ConfigTxt, '755 root root');

	it('matches', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).line({ path: '/boot/firmware/config.txt', line: 'arm_64bit=1' }),
			{ transport: configTxt() },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/line.matches.snap.txt');
	});

	it('appends', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).line({ path: '/boot/firmware/config.txt', line: 'dtoverlay=disable-wifi' }),
			{ transport: configTxt() },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/line.appends.snap.txt');
	});

	it('replaces the matching line', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).line({ path: '/boot/firmware/config.txt', line: 'arm_64bit=0', match: /^arm_64bit=/ }),
			{ transport: configTxt() },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/line.replaces.snap.txt');
	});

	it('absent', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).line({ path: '/boot/firmware/config.txt', line: 'arm_64bit=1', state: 'absent' }),
			{ transport: configTxt() },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/line.absent.snap.txt');
	});

	it('missing file', async () => {
		const snapshot = await snapshotSteps(async (ctx) => file(ctx).line({ path: '/boot/firmware/config.txt', line: 'x' }));

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/line.missing-file.snap.txt');
	});

	it('--check', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).line({ path: '/boot/firmware/config.txt', line: 'dtoverlay=disable-wifi' }),
			{ transport: configTxt(), mode: { check: true } },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/line.check.snap.txt');
	});
});
