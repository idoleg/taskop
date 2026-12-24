import { snapshotSteps } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { ChangedRules, DescribedRules, rulesHost } from '../ufw-state.fake.ts';
import { ufw } from '../ufw.operation.ts';

describe('ufw.rules', () => {
	it('matches', async () => {
		const snapshot = await snapshotSteps(async (ctx) => ufw(ctx).rules(DescribedRules), { transport: rulesHost() });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/rules.matches.snap.txt');
	});

	it('differs', async () => {
		const snapshot = await snapshotSteps(async (ctx) => ufw(ctx).rules(ChangedRules), { transport: rulesHost() });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/rules.differs.snap.txt');
	});

	it('fresh host', async () => {
		const snapshot = await snapshotSteps(async (ctx) => ufw(ctx).rules(ChangedRules), { transport: rulesHost('none') });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/rules.fresh.snap.txt');
	});

	it('keeps the rule of the connection port', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => ufw(ctx).rules({ rules: [{ port: 443, proto: 'tcp' }] }),
			{ transport: rulesHost('allow-rules'), connection: { port: 2222 } },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/rules.connection-port.snap.txt');
	});

	it('--check', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => ufw(ctx).rules(ChangedRules),
			{ transport: rulesHost(), mode: { check: true } },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/rules.check.snap.txt');
	});
});
