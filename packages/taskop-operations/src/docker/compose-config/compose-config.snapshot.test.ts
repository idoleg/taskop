import { snapshotSteps } from 'taskop-core/testing';
import { expect, it } from 'vitest';

import { docker } from '../docker.operation.ts';

it('docker.composeConfig', async () => {
	const snapshot = await snapshotSteps(async (ctx) => (
		docker(ctx).composeConfig({ projectDirectory: '/srv/demo.taskop-staging', envFiles: ['.env'] })
	));

	await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/compose-config.snap.txt');
});
