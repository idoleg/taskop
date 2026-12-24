import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import { pathExists } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { file } from '../file.operation.ts';

describe('file.removed', () => {
	it('absent', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).removed('/opt/legacy'),
			{ transport: createFakeTransport().on(matches(pathExists), { stdout: fixture('path/exists.missing'), exitCode: 1 }) },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/removed.absent.snap.txt');
	});

	it('present', async () => {
		const snapshot = await snapshotSteps(async (ctx) => file(ctx).removed('/opt/legacy'));

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/removed.present.snap.txt');
	});
});
