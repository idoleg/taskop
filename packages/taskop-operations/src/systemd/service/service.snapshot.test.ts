import { snapshotSteps } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { unitHost } from '../systemd-state.fake.ts';
import { systemd } from '../systemd.operation.ts';

describe('systemd.service', () => {
	const started = { name: 'docker', enabled: true, state: 'started' } as const;

	it('matches', async () => {
		const snapshot = await snapshotSteps(async (ctx) => systemd(ctx).service(started), { transport: unitHost('enabled-active') });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/service.matches.snap.txt');
	});

	it('differs', async () => {
		const snapshot = await snapshotSteps(async (ctx) => systemd(ctx).service(started), { transport: unitHost('disabled-inactive') });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/service.differs.snap.txt');
	});

	it('stopped and disabled', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => systemd(ctx).service({ name: 'docker', enabled: false, state: 'stopped' }),
			{ transport: unitHost('enabled-active') },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/service.stop.snap.txt');
	});

	it('masks a running unit', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => systemd(ctx).service({ name: 'docker', masked: true }),
			{ transport: unitHost('enabled-active') },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/service.mask.snap.txt');
	});

	it('unmasks and starts', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => systemd(ctx).service({ ...started, masked: false }),
			{ transport: unitHost('masked') },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/service.unmask.snap.txt');
	});

	it('--check', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => systemd(ctx).service(started),
			{ transport: unitHost('disabled-inactive'), mode: { check: true } },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/service.check.snap.txt');
	});
});
