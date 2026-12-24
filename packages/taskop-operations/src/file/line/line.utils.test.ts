import { describe, expect, it } from 'vitest';

import { applyLine } from './line.utils.ts';

const ConfigTxt = 'dtparam=audio=on\n[all]\narm_64bit=1\n';

describe('applyLine', () => {
	it('present: appends a missing line, keeps the content when it is there', () => {
		expect(applyLine(ConfigTxt, { line: 'dtoverlay=disable-wifi' })).toBe(`${ConfigTxt}dtoverlay=disable-wifi\n`);
		expect(applyLine(ConfigTxt, { line: 'arm_64bit=1' })).toBe(ConfigTxt);
		expect(applyLine('no-newline', { line: 'next' })).toBe('no-newline\nnext\n');
		expect(applyLine('', { line: 'first' })).toBe('first\n');
	});

	it('present with match: replaces the last matching line', () => {
		const content = 'Port 22\n#Port 2200\nPort 22\n';

		expect(applyLine(content, { line: 'Port 2222', match: /^Port / })).toBe('Port 22\n#Port 2200\nPort 2222\n');
		expect(applyLine('Port 2222\n', { line: 'Port 2222', match: /^Port /g })).toBe('Port 2222\n');
	});

	it('absent: removes every match, keeps the content when there is none', () => {
		expect(applyLine('a\nb\na\n', { line: 'a', state: 'absent' })).toBe('b\n');
		expect(applyLine('dtoverlay=x\ndtoverlay=y\nz\n', { line: '', match: /^dtoverlay=/, state: 'absent' })).toBe('z\n');
		expect(applyLine(ConfigTxt, { line: 'missing', state: 'absent' })).toBe(ConfigTxt);
	});
});
