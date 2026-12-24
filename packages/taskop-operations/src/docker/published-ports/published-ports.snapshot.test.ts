import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import { fixture } from 'taskop-shell/testing';
import { expect, it } from 'vitest';

import { docker } from '../docker.operation.ts';

it('docker.publishedPorts', async () => {
	const transport = createFakeTransport().on('docker ps', { stdout: fixture('docker/published-ports.mixed') });
	const snapshot = await snapshotSteps(async (ctx) => docker(ctx).publishedPorts(), { transport });

	await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/published-ports.snap.txt');
});
