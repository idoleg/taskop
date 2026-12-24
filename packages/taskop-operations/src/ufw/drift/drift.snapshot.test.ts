import { snapshotSteps } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { ChangedRules, rulesHost } from '../ufw-state.fake.ts';
import { ufw } from '../ufw.operation.ts';

describe('ufw.drift', () => {
	it('differs', async () => {
		const snapshot = await snapshotSteps(async (ctx) => ufw(ctx).drift(ChangedRules), { transport: rulesHost() });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/drift.snap.txt');
	});
});
