import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { file } from '../file.operation.ts';

describe('file.rsync', () => {
	it('no changes', async () => {
		const snapshot = await snapshotSteps(async (ctx) => file(ctx).rsync('dumps', '/root/dumps'));

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/rsync.no-changes.snap.txt');
	});

	it('changes', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).rsync('dumps', '/root/dumps', { delete: true, exclude: ['*.tmp'] }),
			{ transport: createFakeTransport().setSyncChanges(['<f+++++++++ dump.sql']) },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/rsync.changes.snap.txt');
	});
});
