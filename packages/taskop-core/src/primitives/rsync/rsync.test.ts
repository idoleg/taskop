import { describe, expect, it } from 'vitest';

import { createTestContext } from '../../runner/testing/context.fake.ts';
import { SyncError } from '../../services/index.ts';
import { createFakeTransport } from '../../services/transport/transport.fake.ts';

import { rsync } from './rsync.ts';

describe('rsync', () => {
	it('a failed rsync: the console gets its stderr, not the code of the error', async () => {
		const fake = createFakeTransport();
		const failure = new SyncError('./dumps', 'web1:/root/dumps', { stdout: '', stderr: 'rsync: permission denied\n', exitCode: 23 });
		const transport = { ...fake, sync: async (): Promise<never> => Promise.reject(failure) };
		const { ctx, events } = createTestContext({ transport, hostName: 'web1' });

		await expect(rsync(ctx, { localDirectory: './dumps', remoteDirectory: '/root/dumps' })).rejects.toBe(failure);
		expect(events.filter((event) => event.type === 'command.output')).toMatchObject([
			{ stream: 'stderr', line: 'rsync: permission denied' },
		]);
	});
});
