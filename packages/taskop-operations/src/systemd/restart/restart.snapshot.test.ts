import { snapshotSteps } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { systemd } from '../systemd.operation.ts';

describe('systemd.restart', () => {
	it('restarts', async () => {
		const snapshot = await snapshotSteps(async (ctx) => systemd(ctx).restart('ssh'));

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/restart.snap.txt');
	});
});
