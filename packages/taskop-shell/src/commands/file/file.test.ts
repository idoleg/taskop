import { describe, expect, it } from 'vitest';

import { fixture } from '../../testing.ts';

import { findListing } from '../find/index.ts';

import { fileWrite } from './file-change.ts';
import { directoryState, fileState, pathExists } from './file-state.ts';
import { fileHashes, filesMove } from './file-tree.ts';
import type { DirectoryEntry } from './file.types.ts';

const output = (stdout: string, exitCode = 0, stderr = ''): { stdout: string; stderr: string; exitCode: number } => (
	{ stdout, stderr, exitCode }
);

describe('fileState', () => {
	it('the hash and the attributes of a file', () => {
		expect(fileState.parse(output(fixture('file/state.existing')), '/etc/taskop/app.conf')).toEqual({
			sha256: 'f264833730647d675e3643ce36d36ab035694556c66db6773e49ab18f4077ebb',
			mode: '640',
			owner: 'root',
			group: 'root',
		});
	});

	it('`null` for a missing file', () => {
		expect(fileState.parse(output(fixture('file/state.missing')), '/etc/taskop/no-such.conf')).toBeNull();
	});

	it('an incomplete answer is not understood', () => {
		expect(() => fileState.parse(output('sha256=abc\nmode=640\n'), '/a'))
			.toThrow(expect.objectContaining({ code: 'shell.output.missing-field', details: { field: 'owner' } }));
	});
});

describe('directoryState', () => {
	it.each([
		['directory', { isDirectory: true, mode: '755', owner: 'root', group: 'root' }],
		['other', { isDirectory: false, mode: '640', owner: 'root', group: 'root' }],
		['missing', null],
	])('%s', (name, state) => {
		expect(directoryState.parse(output(fixture(`directory/state/${name}`)), '/srv/app')).toEqual(state);
	});
});

describe('pathExists', () => {
	it('code 1 is «no»', () => {
		expect(pathExists.parse(output(fixture('path/exists.missing'), 1), '/srv/no-such')).toBe(false);
		expect(pathExists.parse(output('', 0), '/srv')).toBe(true);
	});
});

describe('fileWrite', () => {
	it('the parent directories on a line of their own', () => {
		expect(fileWrite.build({ path: '/srv/a b/c', mode: '0644', parents: true }).text)
			.toBe('mkdir -p -- "$(dirname -- \'/srv/a b/c\')"\ncat > \'/srv/a b/c\' && chmod -- 0644 \'/srv/a b/c\'');
	});
});

describe('fileHashes', () => {
	it('the hashes of the files there are, an escaped name unescaped', () => {
		const hashes = fileHashes.parse(output(fixture('file/hashes.some-missing'), 1), { directory: '/srv/app', paths: [] });

		expect([...hashes.keys()]).toEqual(['compose.yaml', 'config/app.env', 'line\\break.txt']);
		expect(hashes.get('compose.yaml')).toBe('87428fc522803d31065e7bce3cf03fe475096631e5e07bbd7a0fde60c4cf25c7');
	});

	it('a newline in a name', () => {
		const hashes = fileHashes.parse(output(`\\${'a'.repeat(64)}  line\\nbreak.txt\n`), { directory: '/srv', paths: [] });

		expect([...hashes.keys()]).toEqual(['line\nbreak.txt']);
	});

	it('no directory — no hashes', () => {
		expect(fileHashes.parse(output(fixture('file/hashes.no-directory')), { directory: '/srv/no-such', paths: [] }).size).toBe(0);
	});
});

describe('filesMove', () => {
	it('no `chown` without an owner', () => {
		expect(filesMove.build({ from: '/s', to: '/t', paths: ['a'] }).text).toContain('\ntrue\n');
	});
});

// what `find -printf '%y %s %T@\0%l\0%f\0'` prints for one entry
const record = (type: string, name: string, modifiedAt = 1_760_000_000, size = 10, target = ''): string =>
	`${type} ${size} ${modifiedAt}.1234567890\0${target}\0${name}\0`;

const entriesOf = (stdout: string): DirectoryEntry[] => {
	const listing = findListing.parse(output(stdout), '/srv');

	if (!('entries' in listing)) {
		throw new Error(listing.error);
	}

	return listing.entries;
};

describe('findListing', () => {
	it('lists one level with GNU find, `-H` for a directory that is a symlink, NULs reach find as `\\0`', () => {
		expect(findListing.build('/srv/my app').text)
			.toBe(`find -H '/srv/my app' -mindepth 1 -maxdepth 1 -printf '%y %s %T@\\0%l\\0%f\\0'`);
	});

	it('a relative path is never an expression of find: `-delete` is a directory', () => {
		expect(findListing.build('-delete').text).toMatch(/^find -H \.\/-delete /);
		expect(findListing.build('srv').text).toMatch(/^find -H \.\/srv /);
	});

	it('folders, files, symlinks, other entries and names with a newline or a tab', () => {
		expect(entriesOf([
			record('d', 'nested', 1_700_000_000, 4096),
			record('f', 'dump.sql', 1_700_000_000),
			record('l', 'hosts-link', 1_700_000_000, 10, '/etc/\thosts'),
			record('s', 'socket'),
			record('f', 'line\nbreak\ttab'),
		].join(''))).toEqual([
			{ name: 'nested', type: 'directory', size: 4096, modifiedAt: new Date(1_700_000_000_123) },
			{ name: 'dump.sql', type: 'file', size: 10, modifiedAt: new Date(1_700_000_000_123) },
			{ name: 'hosts-link', type: 'symlink', size: 10, modifiedAt: new Date(1_700_000_000_123), target: '/etc/\thosts' },
			{ name: 'socket', type: 'other', size: 10, modifiedAt: new Date(1_760_000_000_123) },
			{ name: 'line\nbreak\ttab', type: 'file', size: 10, modifiedAt: new Date(1_760_000_000_123) },
		]);
	});

	it('an empty folder and a cut-off last entry', () => {
		expect(entriesOf('')).toEqual([]);
		expect(entriesOf(`${record('f', 'a')}f 1 1760000000\0`).map(({ name }) => name)).toEqual(['a']);
	});

	it('keeps a space and a newline in a name and the target of a symlink', () => {
		const listing = findListing.parse(output(fixture('find/listing.mixed')), '/srv');

		if (!('entries' in listing)) {
			throw new Error('no entries');
		}

		expect(listing.entries.map(({ name, type }) => [name, type]).sort()).toEqual([
			['.manifest', 'file'],
			['line\nbreak.txt', 'file'],
			['link', 'symlink'],
			['sub', 'directory'],
			['with space.txt', 'file'],
		]);
		expect(listing.entries.find(({ type }) => type === 'symlink')?.target).toBe('/etc/hostname');
	});

	it('the error of `find`', () => {
		expect(findListing.parse(output('', 1, 'find: ‘/root’: Permission denied\n'), '/root'))
			.toEqual({ error: 'find: ‘/root’: Permission denied' });
	});
});
