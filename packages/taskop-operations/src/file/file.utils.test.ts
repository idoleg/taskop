import { describe, expect, it } from 'vitest';

import { backupPathFor, createContentPatch, modeMatches, ownerMatches, sha256, temporaryPathFor } from './file.utils.ts';

describe('file utils', () => {
	it.each([
		[undefined, '644', true],
		['0600', '600', true],
		['600', '600', true],
		['0644', '600', false],
	])('mode %s matches %s: %s', (desired, actual, expected) => {
		expect(modeMatches(desired, actual)).toBe(expected);
	});

	it.each([
		[undefined, true],
		['root', true],
		['root:root', true],
		['root:adm', false],
		['www-data', false],
	])('owner %s matches root:root: %s', (desired, expected) => {
		expect(ownerMatches(desired, { owner: 'root', group: 'root' })).toBe(expected);
	});

	it('keeps the temporary file next to the target', () => {
		expect(temporaryPathFor('/etc/ssh/sshd_config', 'abcd')).toBe('/etc/ssh/.sshd_config.taskop-abcd');
	});

	it('names backups with a sortable timestamp', () => {
		expect(backupPathFor('/etc/ssh/sshd_config', new Date('2026-10-19T13:05:09.123Z')))
			.toBe('/etc/ssh/sshd_config.20261019-130509.bak');
	});

	it('hashes strings and buffers the same way', () => {
		expect(sha256('text')).toBe(sha256(Buffer.from('text')));
	});

	it('diffs text content and skips binary or identical content', () => {
		expect(createContentPatch('/etc/app', 'a\nb\n', 'a\nc\n')?.hunks).toHaveLength(1);
		expect(createContentPatch('/etc/app', 'same', 'same')).toBeUndefined();
		expect(createContentPatch('/etc/app', '', Buffer.from([0, 1, 2]))).toBeUndefined();
	});
});
