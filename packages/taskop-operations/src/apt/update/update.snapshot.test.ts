import { snapshotSteps } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { updatedHost } from '../apt-state.fake.ts';
import type { UpdateAge } from '../apt-state.fake.ts';
import { apt } from '../apt.operation.ts';

describe('apt.update', () => {
	it.each<UpdateAge>(['fresh', 'two-hours', 'missing-stamp'])('%s', async (age) => {
		const snapshot = await snapshotSteps(async (ctx) => apt(ctx).update(), { transport: updatedHost(age) });

		await expect(snapshot.text).toMatchFileSnapshot(`__snapshots__/update.${age}.snap.txt`);
	});

	it('cacheValidTime 0', async () => {
		const snapshot = await snapshotSteps(async (ctx) => apt(ctx).update({ cacheValidTime: 0 }), { transport: updatedHost('fresh') });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/update.always.snap.txt');
	});
});
