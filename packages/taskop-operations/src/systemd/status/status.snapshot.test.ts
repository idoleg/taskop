import { snapshotSteps } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { unitHost } from '../systemd-state.fake.ts';
import type { UnitState } from '../systemd-state.fake.ts';
import { systemd } from '../systemd.operation.ts';

describe('systemd.status', () => {
	it.each<UnitState>(['enabled-active', 'disabled-inactive', 'masked', 'missing'])('%s', async (state) => {
		const snapshot = await snapshotSteps(async (ctx) => systemd(ctx).status('docker'), { transport: unitHost(state) });

		await expect(snapshot.text).toMatchFileSnapshot(`__snapshots__/status.${state}.snap.txt`);
	});
});
