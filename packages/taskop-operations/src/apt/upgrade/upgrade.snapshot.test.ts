import { snapshotSteps } from 'taskop-core/testing';
import { aptUpgradeSimulation } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { updatedHost } from '../apt-state.fake.ts';
import { apt } from '../apt.operation.ts';

describe('apt.upgrade', () => {
	it('nothing to upgrade', async () => {
		const transport = updatedHost('fresh').on(matches(aptUpgradeSimulation), { stdout: fixture('apt/upgrade-simulation.nothing') });
		const snapshot = await snapshotSteps(async (ctx) => apt(ctx).upgrade({ full: true }), { transport });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/upgrade.nothing.snap.txt');
	});

	it('upgrades', async () => {
		const transport = updatedHost('two-hours').on(matches(aptUpgradeSimulation), { stdout: fixture('apt/upgrade-simulation.upgrade') });
		const snapshot = await snapshotSteps(async (ctx) => apt(ctx).upgrade(), { transport });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/upgrade.upgrades.snap.txt');
	});

	it('--check', async () => {
		const transport = updatedHost('two-hours').on(matches(aptUpgradeSimulation), { stdout: fixture('apt/upgrade-simulation.upgrade') });
		const snapshot = await snapshotSteps(async (ctx) => apt(ctx).upgrade(), { transport, mode: { check: true } });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/upgrade.check.snap.txt');
	});
});
