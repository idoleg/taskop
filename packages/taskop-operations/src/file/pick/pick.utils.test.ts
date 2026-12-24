import { describe, expect, it } from 'vitest';

import type { DirectoryEntry } from './pick.types.ts';
import { buildPickOptions, isUnder, matchesFilter, normalizeRoot } from './pick.utils.ts';

const entry = (type: DirectoryEntry['type'], name: string, modifiedSeconds = 1_760_000_000, size = 10): DirectoryEntry => (
	{ name, type, size, modifiedAt: new Date(modifiedSeconds * 1000) }
);

describe('file.pick utils', () => {
	it('root: absolute and normalized; isUnder compares whole segments', () => {
		expect(normalizeRoot('/srv/app/')).toBe('/srv/app');
		expect(normalizeRoot('/')).toBe('/');
		expect(() => normalizeRoot('srv'))
			.toThrow(expect.objectContaining({ code: 'operations.file.pick-relative-root', details: { root: 'srv' } }));
		expect(isUnder('/srv', '/srv/app')).toBe(true);
		expect(isUnder('/srv', '/srv-other')).toBe(false);
		expect(isUnder('/', '/etc')).toBe(true);
	});

	it.each([
		['dump.sql', ['.sql'], true],
		['dump.sql.gz', ['.sql'], false],
		['site.tar.gz', ['*.tar.gz'], true],
		['a.log', ['*.tar.gz', 'a.???'], true],
		['anything', undefined, true],
	])('filter: %s with %j — %s', (name, filter, expected) => {
		expect(matchesFilter(name, filter)).toBe(expected);
	});

	it('options: up, choose here, folders by name, then files from the newest; files hidden for kind directory', () => {
		const entries = [
			entry('file', 'old.sql', 1_700_000_000),
			entry('directory', 'b'),
			entry('file', 'new.sql', 1_760_000_000, 2048),
			entry('directory', 'a'),
			entry('other', 'socket'),
		];

		expect(buildPickOptions({ entries, kind: 'any', directory: '/srv/app', atRoot: false }).map(({ value }) => value)).toEqual([
			'up',
			'here',
			'directory:a',
			'directory:b',
			'file:new.sql',
			'file:old.sql',
		]);
		expect(buildPickOptions({ entries, kind: 'any', directory: '/srv/app', atRoot: false })[4])
			.toMatchObject({ label: 'new.sql', hint: '2.0 KB · 2025-10-09 08:53 UTC' });
		expect(buildPickOptions({ entries, kind: 'directory', directory: '/srv', atRoot: true }).map(({ value }) => value))
			.toEqual(['here', 'directory:a', 'directory:b']);
		expect(buildPickOptions({ entries, kind: 'file', directory: '/srv', atRoot: true }).map(({ value }) => value))
			.toEqual(['directory:a', 'directory:b', 'file:new.sql', 'file:old.sql']);
	});
});
