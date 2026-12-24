import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import { dockerPs } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';
import { expect, it } from 'vitest';

import { docker } from '../docker.operation.ts';

it('docker.ps', async () => {
	const transport = createFakeTransport().on(matches(dockerPs), { stdout: fixture('docker/ps.running') });
	const snapshot = await snapshotSteps(async (ctx) => docker(ctx).ps(), { transport });

	await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/ps.snap.txt');
});
