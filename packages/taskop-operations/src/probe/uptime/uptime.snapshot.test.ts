import { snapshotSteps } from 'taskop-core/testing';
import { expect, it } from 'vitest';

import { probedHost } from '../probe-state.fake.ts';
import { probe } from '../probe.operation.ts';

it('probe.uptime', async () => {
	const snapshot = await snapshotSteps(async (ctx) => probe(ctx).uptime(), { transport: probedHost() });

	await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/uptime.snap.txt');
});
