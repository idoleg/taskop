import { snapshotSteps } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { probedHost } from '../probe-state.fake.ts';
import { probe } from '../probe.operation.ts';

describe('probe.units', () => {
	it('units', async () => {
		const snapshot = await snapshotSteps(async (ctx) => probe(ctx).units(['ssh', 'cron', 'no-such-unit']), { transport: probedHost() });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/units.snap.txt');
	});

	it('no units', async () => {
		const snapshot = await snapshotSteps(async (ctx) => probe(ctx).units([]), { transport: probedHost() });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/units.none.snap.txt');
	});
});
