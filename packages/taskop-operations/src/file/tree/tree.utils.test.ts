import { describe, expect, it } from 'vitest';

import {
	assertGeneratedPaths,
	createManifest,
	EmptyManifest,
	manifestsEqual,
	parentDirectories,
	parseManifest,
	planTree,
	serializeManifest,
	stagingDirectoryFor,
} from './tree.utils.ts';

describe('staging', () => {
	it('puts staging next to the tree', () => {
		expect(stagingDirectoryFor('/root/app/stacks/proxy/')).toBe('/root/app/stacks/proxy.taskop-staging');
	});

	it('lists every directory the moved files may have created', () => {
		expect(parentDirectories(['.env', 'beszel/conf/a.yml', 'beszel/b.yml', 'traefik/dynamic.yml']))
			.toEqual(['beszel', 'beszel/conf', 'traefik']);
		expect(parentDirectories([])).toEqual([]);
	});
});

describe('generated files', () => {
	it('accept relative paths inside the tree that no other file has', () => {
		expect(() => {
			assertGeneratedPaths(['.env', 'config/generated.yml'], ['compose.yml']);
		}).not.toThrow();
	});

	it.each(['', '/etc/passwd', '../outside', '..', '.', './.env', 'a//b', 'a/../b', 'dir/'])('reject %j', (filePath) => {
		expect(() => {
			assertGeneratedPaths([filePath], []);
		}).toThrow(expect.objectContaining({ code: 'operations.file.tree-outside-paths', details: { paths: [filePath] } }));
	});

	it('reject a path of a local file or a repeated one', () => {
		expect(() => {
			assertGeneratedPaths(['compose.yml', '.env', '.env'], ['compose.yml']);
		}).toThrow(expect.objectContaining({ code: 'operations.file.tree-duplicate-paths', details: { paths: ['compose.yml', '.env'] } }));
	});
});

describe('manifest', () => {
	it('round-trips through JSON, keeping appliedAt out of the comparison', () => {
		const manifest = createManifest([{ path: 'compose.yml', sha256: 'aaa' }], ['dashboards']);
		const text = serializeManifest(manifest, new Date('2026-10-19T00:00:00Z'));

		expect(JSON.parse(text)).toEqual({
			files: { 'compose.yml': 'aaa' },
			directories: ['dashboards'],
			appliedAt: '2026-10-19T00:00:00.000Z',
		});
		expect(manifestsEqual(parseManifest(text), manifest)).toBe(true);
		expect(manifestsEqual(manifest, createManifest([{ path: 'compose.yml', sha256: 'bbb' }], ['dashboards']))).toBe(false);
	});

	it.each(['', 'not json', '[]', 'null', '{"files": 1}'])('a missing or broken manifest %j manages nothing', (text) => {
		expect(parseManifest(text)).toEqual(EmptyManifest);
	});

	it('plans by the real hashes on the host', () => {
		const plan = planTree(
			[
				{ path: 'compose.yml', sha256: 'same' },
				{ path: 'vector/vector.yaml', sha256: 'new-hash' },
				{ path: 'added.yml', sha256: 'added' },
			],
			new Map([['compose.yml', 'same'], ['vector/vector.yaml', 'old-hash']]),
			{ files: { 'compose.yml': 'same', 'vector/vector.yaml': 'old-hash', 'gone.yml': 'x' }, directories: ['dashboards', 'old-dir'] },
			['dashboards'],
		);

		expect(plan).toEqual({
			unchanged: ['compose.yml'],
			added: ['added.yml'],
			modified: ['vector/vector.yaml'],
			removed: ['gone.yml'],
			removedDirectories: ['old-dir'],
		});
	});

	it('never removes files that were not in the manifest', () => {
		const plan = planTree([], new Map(), EmptyManifest, []);

		expect(plan.removed).toEqual([]);
		expect(plan.removedDirectories).toEqual([]);
	});
});
