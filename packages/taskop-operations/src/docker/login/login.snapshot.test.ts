import { maskSecret } from 'taskop-core';
import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { docker } from '../docker.operation.ts';

describe('docker.login', () => {
	it('logged in', async () => {
		const snapshot = await snapshotSteps(async (ctx) => docker(ctx).login({
			registry: 'registry.example.com',
			username: 'deployer',
			password: maskSecret(ctx, 'glpat-fake-token'),
		}));

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/login.matches.snap.txt');
	});

	it('logs in', async () => {
		const transport = createFakeTransport().on('expected="$(cat)"', { exitCode: 1 });
		const snapshot = await snapshotSteps(
			async (ctx) => docker(ctx).login({
				registry: 'registry.example.com',
				username: 'deployer',
				password: maskSecret(ctx, 'glpat-fake-token'),
			}),
			{ transport },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/login.missing.snap.txt');
	});
});
