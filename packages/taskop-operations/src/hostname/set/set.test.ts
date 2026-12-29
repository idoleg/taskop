import { createFakeTransport, createTestContext } from 'taskop-core/testing';
import { hostname as hostnameCommand } from 'taskop-shell';
import { matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { hostname } from '../hostname.operation.ts';

describe('hostname', () => {
	// the matching and another name: `__snapshots__/set.*.snap.txt`
	it.each([
		['set only until the reboot', 'web1\ncloud-vm-1234\n'],
		['no /etc/hostname', 'web1\n'],
	])('sets the name: %s', async (_, stdout) => {
		const transport = createFakeTransport().on(matches(hostnameCommand), { stdout });
		const { ctx } = createTestContext({ transport });

		expect(await hostname(ctx).set('web1')).toMatchObject({ status: 'changed' });
	});

	it.each(['web_1', '-web', 'web1.example.com', ''])('fails on a name that is not a hostname: %j', async (name) => {
		const { ctx } = createTestContext();

		await expect(hostname(ctx).set(name)).rejects.toMatchObject({ code: 'operations.hostname.invalid-name', details: { name } });
	});
});
