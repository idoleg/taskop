import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { wait } from '../wait.operation.ts';

describe('wait.port', () => {
	it('open', async () => {
		const snapshot = await snapshotSteps(async (ctx) => wait(ctx).port({ port: 8080 }));

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/port.open.snap.txt');
	});

	it('stays closed', async () => {
		const transport = createFakeTransport().on('/dev/tcp', { exitCode: 1 });
		const snapshot = await snapshotSteps(async (ctx) => wait(ctx).port({ port: 8080, timeout: 3, interval: 1 }), { transport });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/port.closed.snap.txt');
	});

	it('--check', async () => {
		const transport = createFakeTransport().on('/dev/tcp', { exitCode: 1 });
		const snapshot = await snapshotSteps(async (ctx) => wait(ctx).port({ port: 8080 }), { transport, mode: { check: true } });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/port.check.snap.txt');
	});
});
