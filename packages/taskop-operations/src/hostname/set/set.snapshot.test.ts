import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import { hostname as hostnameCommand } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { hostname } from '../hostname.operation.ts';

const host = (): ReturnType<typeof createFakeTransport> =>
	createFakeTransport().on(matches(hostnameCommand), { stdout: fixture('hostname/default') });

describe('hostname.set', () => {
	it('matches', async () => {
		const snapshot = await snapshotSteps(async (ctx) => hostname(ctx).set('taskop-fixtures'), { transport: host() });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/set.matches.snap.txt');
	});

	it('differs', async () => {
		const snapshot = await snapshotSteps(async (ctx) => hostname(ctx).set('web1'), { transport: host() });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/set.differs.snap.txt');
	});

	it('--check', async () => {
		const snapshot = await snapshotSteps(async (ctx) => hostname(ctx).set('web1'), { transport: host(), mode: { check: true } });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/set.check.snap.txt');
	});
});
