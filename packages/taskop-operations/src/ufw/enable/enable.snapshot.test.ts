import { snapshotSteps } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { statusHost } from '../ufw-state.fake.ts';
import { ufw } from '../ufw.operation.ts';

describe('ufw.enable', () => {
	it.each(['active', 'inactive'] as const)('%s', async (state) => {
		const snapshot = await snapshotSteps(async (ctx) => ufw(ctx).enable(), { transport: statusHost(state) });

		await expect(snapshot.text).toMatchFileSnapshot(`__snapshots__/enable.${state}.snap.txt`);
	});
});
