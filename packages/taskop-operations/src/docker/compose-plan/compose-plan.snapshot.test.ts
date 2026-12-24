import { snapshotSteps } from 'taskop-core/testing';
import { expect, it } from 'vitest';

import { demoHost, DemoProject } from '../docker-state.fake.ts';
import { docker } from '../docker.operation.ts';

it('docker.composePlan', async () => {
	const snapshot = await snapshotSteps(async (ctx) => docker(ctx).composePlan(DemoProject), { transport: demoHost('dry-run.recreate') });

	await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/compose-plan.recreate.snap.txt');
});
