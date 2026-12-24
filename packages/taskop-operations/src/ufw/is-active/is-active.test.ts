import { createFakeTransport, createTestContext } from 'taskop-core/testing';
import type { FakeResponse } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { ufw } from '../ufw.operation.ts';

describe('ufw.isActive', () => {
	it('not installed — inactive', async () => {
		const isActiveWith = async (response: FakeResponse): Promise<boolean> =>
			ufw(createTestContext({ transport: createFakeTransport().on('ufw status', response) }).ctx).isActive();

		expect(await isActiveWith({ exitCode: 127, stderr: 'ufw: command not found' })).toBe(false);
	});
});
