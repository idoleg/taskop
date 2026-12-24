import { snapshotSteps } from 'taskop-core/testing';
import { expect, it } from 'vitest';

import { DemoProject } from '../docker-state.fake.ts';
import { docker } from '../docker.operation.ts';

it('docker.restart', async () => {
	const snapshot = await snapshotSteps(async (ctx) => docker(ctx).restart({ ...DemoProject, services: ['api', 'worker'] }));

	await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/restart.snap.txt');
});
