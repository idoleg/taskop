import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { answerFile } from '../../file/file-state.fake.ts';

import { sysctl } from '../sysctl.operation.ts';

import { renderSysctlConfig } from './set.utils.ts';

const Ipv6 = {
	name: '90-disable-ipv6',
	comment: 'managed by taskop',
	values: { 'net.ipv6.conf.all.disable_ipv6': 1, 'net.ipv6.conf.default.disable_ipv6': 1 },
};

describe('sysctl.set', () => {
	it('matches', async () => {
		const transport = answerFile(createFakeTransport(), renderSysctlConfig(Ipv6));
		const snapshot = await snapshotSteps(async (ctx) => sysctl(ctx).set(Ipv6), { transport });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/set.matches.snap.txt');
	});

	it('missing', async () => {
		const snapshot = await snapshotSteps(async (ctx) => sysctl(ctx).set(Ipv6));

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/set.missing.snap.txt');
	});

	it('--check', async () => {
		const snapshot = await snapshotSteps(async (ctx) => sysctl(ctx).set(Ipv6), { mode: { check: true } });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/set.check.snap.txt');
	});
});
