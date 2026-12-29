import { rawShell } from 'taskop-shell';
import { describe, expect, it } from 'vitest';

import { createClock } from '../clock/index.ts';

import { completeRuntime, createDefaultRuntime } from './runtime.ts';
import { createTransportCommand } from './transport-command.ts';
import { createFakeTransport } from './transport.fake.ts';

describe('runtime', () => {
	it('the default runtime runs local commands on this machine', async () => {
		const transport = createDefaultRuntime().createTransport({ kind: 'local' });

		try {
			const result = await transport.exec(createTransportCommand(rawShell`printf %s ${'local'}`));

			expect(result).toMatchObject({ exitCode: 0, stdout: 'local' });
		} finally {
			await transport.close();
		}
	});

	it('a new transport for every request: a run closes its own', () => {
		const runtime = createDefaultRuntime();

		expect(runtime.createTransport({ kind: 'local' })).not.toBe(runtime.createTransport({ kind: 'local' }));
	});

	it('what the caller passes replaces the default, the rest stays', () => {
		const local = createFakeTransport();
		const runtime = completeRuntime({ createTransport: () => local });

		expect(runtime.createTransport({ kind: 'local' })).toBe(local);
		expect(runtime.runProcess).toBe(createDefaultRuntime().runProcess);
	});
});

describe('createClock', () => {
	it('fixed: the same timestamp and no time passing', () => {
		const clock = createClock({ kind: 'fixed', timestamp: 1000 });

		expect([clock.now(), clock.now(), clock.monotonic()]).toEqual([1000, 1000, 0]);
	});

	it('system: the time of the machine', () => {
		const before = Date.now();

		expect(createClock({ kind: 'system' }).now()).toBeGreaterThanOrEqual(before);
	});
});
