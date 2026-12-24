import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import { dockerInspect } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { docker } from '../docker.operation.ts';

describe('docker.inspect', () => {
	it('containers', async () => {
		const transport = createFakeTransport().on(matches(dockerInspect), { stdout: fixture('docker/inspect.healthy-and-plain') });
		const snapshot = await snapshotSteps(async (ctx) => docker(ctx).inspect(['demo-api-1', 'demo-worker-1']), { transport });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/inspect.snap.txt');
	});

	it('no names', async () => {
		const snapshot = await snapshotSteps(async (ctx) => docker(ctx).inspect([]));

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/inspect.none.snap.txt');
	});
});
