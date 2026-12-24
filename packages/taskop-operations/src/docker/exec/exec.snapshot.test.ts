import { maskSecret } from 'taskop-core';
import { snapshotSteps } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { docker } from '../docker.operation.ts';

describe('docker.exec', () => {
	const exec = { projectDirectory: '/srv/demo', service: 'postgres', command: ['psql', '-h', '127.0.0.1'], input: 'select 1;\n' };

	it('changes', async () => {
		const snapshot = await snapshotSteps(async (ctx) => (
			docker(ctx).exec({ ...exec, secretEnv: { PGPASSWORD: maskSecret(ctx, 'fake-postgres-password') } })
		));

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/exec.changes.snap.txt');
	});

	it('read-only in --check', async () => {
		const snapshot = await snapshotSteps(async (ctx) => docker(ctx).exec({ ...exec, readOnly: true }), { mode: { check: true } });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/exec.read-only-check.snap.txt');
	});

	it('--check', async () => {
		const snapshot = await snapshotSteps(async (ctx) => docker(ctx).exec(exec), { mode: { check: true } });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/exec.check.snap.txt');
	});
});
