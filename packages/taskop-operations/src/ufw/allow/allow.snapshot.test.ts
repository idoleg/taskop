import { snapshotSteps } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { rulesHost } from '../ufw-state.fake.ts';
import { ufw } from '../ufw.operation.ts';

describe('ufw.allow', () => {
	it('present', async () => {
		const snapshot = await snapshotSteps(async (ctx) => ufw(ctx).allow({ port: 2222, proto: 'tcp' }), { transport: rulesHost() });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/allow.present.snap.txt');
	});

	it('missing', async () => {
		const snapshot = await snapshotSteps(async (ctx) => ufw(ctx).allow({ port: 443, proto: 'tcp' }), { transport: rulesHost() });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/allow.missing.snap.txt');
	});
});
