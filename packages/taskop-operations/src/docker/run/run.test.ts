import { createFakeTransport, createTestContext } from 'taskop-core/testing';
import { dockerInfo } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { docker } from '../docker.operation.ts';

describe('docker.run', () => {
	it('on the host of the task, without checking local docker', async () => {
		const transport = createFakeTransport();
		const localTransport = createFakeTransport();
		const { ctx } = createTestContext({ transport, localTransport });

		await docker(ctx).run({ image: 'alpine', command: ['true'], volumes: [{ source: '/srv', target: '/srv' }] });

		expect(transport.scripts()).toHaveLength(1);
		expect(localTransport.calls).toEqual([]);
	});

	it('local: checks docker once per run, relative sources from the root directory, secrets before the input', async () => {
		const localTransport = createFakeTransport().on(matches(dockerInfo), { stdout: fixture('docker/info.json-desktop') });
		const { ctx } = createTestContext({ localTransport, rootDirectory: '/home/me/infrastructure' });
		const options = {
			local: true,
			image: 'postgres:16-alpine',
			command: ['psql'],
			volumes: [{ source: 'local/backups', target: '/backups' }],
			secretEnv: { PGPASSWORD: 'secret' },
			input: 'select 1;\n',
		};

		await docker(ctx).run(options);
		await docker(ctx).run(options);

		const scripts = localTransport.scripts();

		expect(scripts.filter((script) => script.startsWith('docker info'))).toHaveLength(1);
		expect(scripts[1]).toContain('-v /home/me/infrastructure/local/backups:/backups postgres:16-alpine sh -c');
		expect(scripts[1]).not.toContain('secret');
		expect(localTransport.calls[1]).toMatchObject({ input: 'secret\nselect 1;\n' });
	});

	it('local: a clear error when local docker is not running', async () => {
		const localTransport = createFakeTransport().on('docker info', { exitCode: 1 });
		const { ctx } = createTestContext({ localTransport });

		await expect(docker(ctx).run({ local: true, image: 'alpine' }))
			.rejects.toMatchObject({ code: 'operations.docker.local-not-running', details: {} });
		expect(localTransport.scripts()).toHaveLength(1);
	});
});
