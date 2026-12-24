import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import * as commands from './commands/catalog.ts';
import { readFixture } from './testing.ts';

const FixturesDirectory = new URL('../fixtures/', import.meta.url);
const DatePattern = /^\d{4}-\d{2}-\d{2}$/;

const toPrefix = (name: string): string => name.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

const allFixtures = readdirSync(fileURLToPath(FixturesDirectory), { recursive: true, encoding: 'utf8' })
	.filter((file) => file.endsWith('.txt'))
	.map((file) => file.replace(/\.txt$/, ''));

// The output is a binary archive, not text: the command is checked by its tests through `tar`.
const BinaryOutput = new Set(['tarArchive']);

describe('fixtures', () => {
	// `systemctlShow` is `systemctl/show.<case>` or `systemctl/show/<case>`, `missingPrograms` — `missing-programs/<case>`
	it.each(Object.keys(commands).filter((name) => !BinaryOutput.has(name)))('%s has at least one', (name) => {
		const prefix = `${toPrefix(name)}-`;

		expect(allFixtures.filter((fixture) => fixture.replaceAll(/[/.]/g, '-').startsWith(prefix))).not.toEqual([]);
	});

	it('there are some', () => {
		expect(allFixtures.length).toBeGreaterThan(0);
	});

	it.each(allFixtures)('%s says what produced it', (name) => {
		const { command, date, os } = readFixture(name);

		expect(command).not.toBe('');
		expect(date).toMatch(DatePattern);
		expect(os).not.toBe('');
	});
});
