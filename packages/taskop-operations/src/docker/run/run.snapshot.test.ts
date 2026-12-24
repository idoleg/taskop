import { maskSecret } from 'taskop-core';
import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import { dockerInfo } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { docker } from '../docker.operation.ts';

describe('docker.run', () => {
	it('on the host', async () => {
		const snapshot = await snapshotSteps(async (ctx) => docker(ctx).run({
			image: 'alpine',
			command: ['true'],
			volumes: [{ source: '/srv', target: '/srv', readOnly: true }],
		}));

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/run.host.snap.txt');
	});

	it('local, with secrets and stdin', async () => {
		const localTransport = createFakeTransport().on(matches(dockerInfo), { stdout: fixture('docker/info.json-desktop') });
		const snapshot = await snapshotSteps(
			async (ctx) => docker(ctx).run({
				local: true,
				image: 'postgres:16-alpine',
				command: ['psql'],
				volumes: [{ source: 'local/backups', target: '/backups' }],
				secretEnv: { PGPASSWORD: maskSecret(ctx, 'fake-postgres-password') },
				input: 'select 1;\n',
			}),
			{ localTransport, rootDirectory: '/home/me/infrastructure' },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/run.local.snap.txt');
	});

	it('local docker is not running', async () => {
		const localTransport = createFakeTransport().on(matches(dockerInfo), { exitCode: 1, stderr: fixture('docker/info.not-running') });
		const snapshot = await snapshotSteps(async (ctx) => docker(ctx).run({ local: true, image: 'alpine' }), { localTransport });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/run.local-not-running.snap.txt');
	});
});
