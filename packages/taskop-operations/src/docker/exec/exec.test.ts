import { createFakeTransport, createTestContext } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { docker } from '../docker.operation.ts';

describe('docker.exec', () => {
	it('secrets and the input go through stdin, changed unless read-only, not run in --check', async () => {
		const transport = createFakeTransport();
		const { ctx } = createTestContext({ transport });
		const options = {
			projectDirectory: '/home/me/app',
			service: 'postgres',
			command: ['psql', '-h', '127.0.0.1'],
			secretEnv: { PGPASSWORD: 'secret' },
			input: 'select 1;\n',
		};

		expect(await docker(ctx).exec(options)).toMatchObject({ status: 'changed' });
		expect(await docker(ctx).exec({ ...options, readOnly: true })).toMatchObject({ status: 'ok' });
		expect(transport.scripts()[0]).not.toContain('secret');
		expect(transport.calls[0]).toMatchObject({ input: 'secret\nselect 1;\n' });

		const checkTransport = createFakeTransport();
		const { ctx: checkCtx } = createTestContext({ transport: checkTransport, mode: { check: true } });

		expect(await docker(checkCtx).exec(options)).toMatchObject({ status: 'would-change' });
		expect(await docker(checkCtx).exec({ ...options, readOnly: true })).toMatchObject({ status: 'ok' });
		expect(checkTransport.scripts()).toHaveLength(1);
	});
});
