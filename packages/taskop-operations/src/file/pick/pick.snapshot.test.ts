import { createFakeTransport, scriptedInteraction, snapshotSteps } from 'taskop-core/testing';
import { fixture } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { file } from '../file.operation.ts';

import type { FilePickOptions } from './pick.types.ts';

// `find/listing.mixed` lists /srv/tree
const Pick: FilePickOptions = {
	where: 'host',
	root: '/srv/tree',
	kind: 'file',
	message: 'What to download',
	nonInteractiveHint: 'Pass --var path',
};

const host = (): ReturnType<typeof createFakeTransport> =>
	createFakeTransport().on('find -H /srv/tree ', { stdout: fixture('find/listing.mixed') });

describe('file.pick', () => {
	it('chooses a file', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).pick(Pick),
			{ transport: host(), interaction: scriptedInteraction([{ kind: 'select', answer: 'file:with space.txt' }]) },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/pick.file.snap.txt');
	});

	it('without a terminal', async () => {
		const snapshot = await snapshotSteps(async (ctx) => file(ctx).pick(Pick), { transport: host() });

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/pick.non-interactive.snap.txt');
	});
});
