import { describe, expect, it } from 'vitest';

import { createTestContext } from '../../runner/testing/context.fake.ts';
import { createFakeTransport } from '../../services/transport/transport.fake.ts';

import { MissingProgramsError } from '../invoke/index.ts';

import { programs } from './programs.ts';

describe('programs', () => {
	it('require: one read-only command for all, an error naming every missing program', async () => {
		const transport = createFakeTransport().on('command -v', { stdout: 'openssl\ncurl\n' });
		const { ctx, events } = createTestContext({ transport, kind: 'preflight' });

		const failure = programs(ctx).require(['ss', 'openssl', 'curl'], { by: 'probe.certificate' });

		await expect(failure).rejects.toThrow(MissingProgramsError);
		await expect(failure).rejects.toMatchObject({
			code: 'core.programs.missing',
			details: { programs: ['openssl', 'curl'], hostName: 'test-host', by: 'probe.certificate' },
		});
		expect(transport.scripts()).toHaveLength(1);
		expect(events.filter((event) => event.type === 'command.started').every((event) => event.readOnly)).toBe(true);
	});

	it('the answer is cached for the host: the next task does not ask again', async () => {
		const transport = createFakeTransport();
		const { ctx, createContext } = createTestContext({ transport });

		expect(await programs(ctx).has('ss')).toBe(true);
		expect(await programs(createContext('task', 'next')).has('ss')).toBe(true);
		await programs(createContext('task', 'third')).require(['ss'], { by: 'probe.ports' });
		expect(transport.scripts()).toHaveLength(1);
	});

	it('asks only about the names not checked yet', async () => {
		const transport = createFakeTransport();
		const { ctx } = createTestContext({ transport });

		await programs(ctx).require(['ss', 'curl'], { by: 'first' });
		await programs(ctx).require(['curl', 'openssl'], { by: 'second' });

		expect(transport.scripts()).toHaveLength(2);
		expect(transport.scripts()[1]).toContain('openssl');
		expect(transport.scripts()[1]).not.toContain('curl');
	});

	it('only names, not paths or expressions', async () => {
		const { ctx } = createTestContext();

		await expect(programs(ctx).has('ss; rm -rf /')).rejects
			.toMatchObject({ code: 'shell.programs.invalid-names', details: { names: ['ss; rm -rf /'] } });
	});
});
