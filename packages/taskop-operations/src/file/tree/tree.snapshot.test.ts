import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createFakeTransport, snapshotSteps } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { answerTreeState } from '../file-state.fake.ts';
import { file } from '../file.operation.ts';

import type { FileTreeOptions } from './tree.types.ts';

describe('file.tree', () => {
	const Files: Record<string, string> = {
		'compose.yml': 'services:\n  vector: {}\n',
		'vector/vector.yaml': 'sources: new\n',
	};
	const RemoteDirectory = '/root/app/stacks/monitoring-agent';
	let localDirectory = '';

	const treeOptions = (overrides: Partial<FileTreeOptions> = {}): FileTreeOptions => ({
		localDirectory,
		remoteDirectory: RemoteDirectory,
		manifest: '/root/app/.taskop/manifest.monitoring-agent.json',
		...overrides,
	});
	const host = (remoteFiles: Record<string, string>, manifestFiles: Record<string, string> = {}): FakeTransport =>
		answerTreeState(createFakeTransport(), '/root/app/.taskop/manifest.monitoring-agent.json', remoteFiles, manifestFiles);

	beforeAll(async () => {
		localDirectory = await mkdtemp(path.join(tmpdir(), 'taskop-tree-snapshot-'));
		await mkdir(path.join(localDirectory, 'vector'));
		await mkdir(path.join(localDirectory, 'dashboards'));
		await writeFile(path.join(localDirectory, 'dashboards', 'host.json'), '{}\n');
		await Promise.all(Object.entries(Files).map(async ([filePath, content]) =>
			writeFile(path.join(localDirectory, filePath), content)));
	});

	afterAll(async () => {
		await rm(localDirectory, { recursive: true, force: true });
	});

	it('fresh host', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).tree(treeOptions({ owner: 'deploy', exclude: ['dashboards/**'] })),
			{ transport: host({}), rootDirectory: localDirectory },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/tree.fresh.snap.txt');
	});

	it('up to date', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).tree(treeOptions({ exclude: ['dashboards/**'] })),
			{ transport: host(Files, Files), rootDirectory: localDirectory },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/tree.matches.snap.txt');
	});

	it('changed, removed and generated files, validated', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).tree(treeOptions({
				exclude: ['dashboards/**'],
				files: [{ path: '.env', content: `APP_DIRECTORY='/root/app'\n` }],
				validate: async () => {},
			})),
			{
				transport: host({ ...Files, 'vector/vector.yaml': 'sources: old\n' }, { ...Files, 'old/removed.yml': 'x' }),
				rootDirectory: localDirectory,
			},
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/tree.differs.snap.txt');
	});

	it('rsync directories', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).tree(treeOptions({ rsyncDirectories: ['dashboards'] })),
			{ transport: host(Files, Files).setSyncChanges(['<f+++++++++ host.json']), rootDirectory: localDirectory },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/tree.rsync.snap.txt');
	});

	it('failed validation', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).tree(treeOptions({
				exclude: ['dashboards/**'],
				validate: async () => {
					throw new Error('compose config failed');
				},
			})),
			{ transport: host({}, { 'gone.yml': 'x' }), rootDirectory: localDirectory },
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/tree.invalid.snap.txt');
	});

	it('--check', async () => {
		const snapshot = await snapshotSteps(
			async (ctx) => file(ctx).tree(treeOptions({ exclude: ['dashboards/**'] })),
			{
				transport: host({ 'compose.yml': Files['compose.yml'] }, { 'gone.yml': 'x' }),
				rootDirectory: localDirectory,
				mode: { check: true },
			},
		);

		await expect(snapshot.text).toMatchFileSnapshot('__snapshots__/tree.check.snap.txt');
	});
});
