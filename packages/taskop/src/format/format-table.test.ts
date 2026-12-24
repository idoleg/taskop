import type { LogTable } from 'taskop-core/client';
import { describe, expect, it } from 'vitest';

import { formatTable } from './format-table.ts';

const dumps: LogTable = {
	columns: [
		{ key: 'database', label: 'Name' },
		{ key: 'size', label: 'Volume', align: 'right' },
		{ key: 'file', label: 'File' },
	],
	rows: [
		{ database: 'billing_accounts', size: '1.2 MB', file: '/backups/edge/billing_accounts-2026-10-25T12-00.dump' },
		{ database: 'cms-db', size: '512 B', file: '/backups/edge/cms-db-2026-10-25T12-00.dump' },
	],
};

const lines = (table: LogTable, width?: number): string[] => {
	const { header, rows } = formatTable(table, width);

	return [...header, ...rows];
};

describe('formatTable', () => {
	it('aligns the columns by the longest cell, numbers on the right, without trailing spaces', () => {
		expect(lines(dumps)).toEqual([
			'Name              Volume  File',
			'billing_accounts  1.2 MB  /backups/edge/billing_accounts-2026-10-25T12-00.dump',
			'cms-db             512 B  /backups/edge/cms-db-2026-10-25T12-00.dump',
		]);
	});

	it('a narrow terminal: the last column wraps under itself, then the widest of the others are cut', () => {
		expect(lines(dumps, 50)).toEqual([
			'Name              Volume  File',
			'billing_accounts  1.2 MB  /backups/edge/billing_ac',
			'                          counts-2026-10-25T12-00.',
			'                          dump',
			'cms-db             512 B  /backups/edge/cms-db-202',
			'                          6-10-25T12-00.dump',
		]);
		// not narrower than the header: `Volume` and its sizes stay whole, the database gives way
		expect(lines(dumps, 30)).toEqual([
			'Name  Volume  File',
			'bil…  1.2 MB  /backups/edge/bi',
			'              lling_accounts-2',
			'              026-10-25T12-00.',
			'              dump',
			'cms…   512 B  /backups/edge/cm',
			'              s-db-2026-10-25T',
			'              12-00.dump',
		]);
		expect(lines(dumps, 30).every((line) => line.length <= 30)).toBe(true);
	});

	it('words wrap at spaces; tabs and line breaks in a cell become spaces', () => {
		const table: LogTable = {
			columns: [{ key: 'check', label: 'Check' }, { key: 'state', label: 'State' }],
			rows: [{ check: 'IPv6', state: 'enabled on eth0\tand wlan0 —\nrun edge:ipv6 and system:reboot to apply it' }],
		};

		expect(lines(table, 40)).toEqual([
			'Check  State',
			'IPv6   enabled on eth0 and wlan0 — run',
			'       edge:ipv6 and system:reboot to',
			'       apply it',
		]);
	});

	it('a missing cell is empty; no columns — nothing', () => {
		expect(lines({ columns: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }], rows: [{ a: 1 } as never] }))
			.toEqual(['A  B', '1']);
		expect(lines({ columns: [], rows: [] })).toEqual([]);
	});
});
