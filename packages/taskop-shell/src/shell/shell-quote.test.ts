import { describe, expect, it } from 'vitest';

import { quoteRsyncArgument, quoteShellArgument } from './shell-quote.ts';

describe('quoteShellArgument', () => {
	it.each([
		['simple', 'simple'],
		['/etc/ssh/sshd_config', '/etc/ssh/sshd_config'],
		['--flag=value', '--flag=value'],
		['user@host:22', 'user@host:22'],
		['', `''`],
		['with space', `'with space'`],
		[`it's`, `'it'\\''s'`],
		['~', `'~'`],
	])('quotes %j as %s', (value, quoted) => {
		expect(quoteShellArgument(value)).toBe(quoted);
	});
});

describe('quoteRsyncArgument', () => {
	it('doubles a quote inside quotes: rsync knows no backslashes', () => {
		expect(quoteRsyncArgument(`it's`)).toBe(`'it''s'`);
	});

	it('leaves a safe argument as it is', () => {
		expect(quoteRsyncArgument('-oControlPath=/tmp/cm')).toBe('-oControlPath=/tmp/cm');
	});
});
