import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { dpkgQueryInstalled } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { apt } from '../apt.operation.ts';

describe('apt.packages', () => {
	const host = (): FakeTransport => createFakeTransport()
		.on(matches(dpkgQueryInstalled), { stdout: fixture('dpkg-query/installed-and-absent'), exitCode: 1 });

	it('installed', async () => {
		const snapshot = await snapshotSteps(async (ctx) => apt(ctx).packages(['docker-ce', 'ufw']), { transport: host() });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/packages.installed.snap.txt');
	});

	it('missing', async () => {
		const snapshot = await snapshotSteps(async (ctx) => apt(ctx).packages(['docker-ce', 'ufw', 'fail2ban']), { transport: host() });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/packages.missing.snap.txt');
	});

	it('--check', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => apt(ctx).packages(['docker-ce', 'ufw', 'fail2ban']),
			{ transport: host(), mode: { check: true } },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/packages.check.snap.txt');
	});
});
