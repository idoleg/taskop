import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import { directoryState } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { file } from '../file.operation.ts';

describe('file.directory', () => {
	const options = { path: '/srv/app', mode: '0755', owner: 'root:root' };

	it.each(['directory', 'missing', 'other'])('%s', async (state) => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).directory(options),
			{ transport: createFakeTransport().on(matches(directoryState), { stdout: fixture(`directory/state/${state}`) }) },
		);

		await expect(snapshot.text).toMatchFileSnapshot(`__snapshots__/directory.${state}.snap.txt`);
	});

	it('mode differs', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).directory({ ...options, mode: '0700' }),
			{ transport: createFakeTransport().on(matches(directoryState), { stdout: fixture('directory/state/directory') }) },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/directory.mode-differs.snap.txt');
	});

	it('--check', async () => {
		const snapshot = await snapshotSteps(async (ctx) => file(ctx).directory(options), { mode: { check: true } });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/directory.check.snap.txt');
	});
});
