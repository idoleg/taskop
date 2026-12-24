import { createTestContext } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { probedHost } from './probe-state.fake.ts';
import { probe } from './probe.operation.ts';

// The parsing: the commands of `taskop-shell`; every probe on its own, no openssl, no units: `<probe>/*.snapshot.test.ts`.

describe('probe', () => {
	it('only reads, also in preflight', async () => {
		const { ctx, events } = createTestContext({ transport: probedHost(), kind: 'preflight' });

		expect(await probe(ctx).ports()).toHaveLength(3);
		expect(await probe(ctx).units(['ssh', 'cron', 'no-such-unit'])).toEqual([
			{ name: 'ssh', active: true, activeState: 'active' },
			{ name: 'cron', active: true, activeState: 'active' },
			{ name: 'no-such-unit', active: false, activeState: 'inactive' },
		]);
		expect(await probe(ctx).disk()).toMatchObject({ path: '/', totalBytes: 50_839_412_736 });
		expect(await probe(ctx).failedUnits()).toEqual(['broken.service']);
		expect(await probe(ctx).certificate({ port: 443 })).toHaveProperty('expiresAt');
		expect((await probe(ctx).uptime()).seconds).toBeGreaterThan(0);
		expect((await probe(ctx).load()).memory.availablePercent).toBeGreaterThan(0);

		const commands = events.filter((event) => event.type === 'command.started');

		// seven probes and one check of ss and openssl each, before the probe that needs it
		expect(commands).toHaveLength(9);
		expect(commands.every((event) => event.readOnly)).toBe(true);
	});

	it('the free percent is of what a regular user can take', async () => {
		const { ctx } = createTestContext({ transport: probedHost() });
		const { usedBytes, freeBytes, freePercent } = await probe(ctx).disk();

		expect(freePercent).toBeCloseTo((freeBytes / (usedBytes + freeBytes)) * 100);
	});
});
