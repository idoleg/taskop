import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import { timedatectlShow } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { timezone } from '../timezone.operation.ts';

// `Etc/UTC`
const host = (): ReturnType<typeof createFakeTransport> =>
	createFakeTransport().on(matches(timedatectlShow), { stdout: fixture('timedatectl/show.container') });

describe('timezone.set', () => {
	it('matches', async () => {
		const snapshot = await snapshotSteps(async (ctx) => timezone(ctx).set('Etc/UTC'), { transport: host() });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/set.matches.snap.txt');
	});

	it('differs', async () => {
		const snapshot = await snapshotSteps(async (ctx) => timezone(ctx).set('Etc/GMT-3'), { transport: host() });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/set.differs.snap.txt');
	});

	it('--check', async () => {
		const snapshot = await snapshotSteps(async (ctx) => timezone(ctx).set('Etc/GMT-3'), { transport: host(), mode: { check: true } });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/set.check.snap.txt');
	});
});
