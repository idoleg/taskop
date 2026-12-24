import { describe, expect, it } from 'vitest';

import { findTemplateReferences, renderTemplate } from './template-references.utils.ts';

describe('findTemplateReferences', () => {
	it.each<[string, string, string[]]>([
		['none', 'PORT=3000\n', []],
		['one', 'TOKEN={{ op://vault/item/token }}', ['op://vault/item/token']],
		['spaces in names', 'IP={{ op://Shared Vault/Host Credentials/IP }}', ['op://Shared Vault/Host Credentials/IP']],
		['no spaces inside braces', 'A={{op://vault/a/b}}', ['op://vault/a/b']],
		['several on a line, duplicates once', 'URL={{ op://v/db/user }}:{{ op://v/db/password }}@{{ op://v/db/user }}', [
			'op://v/db/user',
			'op://v/db/password',
		]],
		['never across lines', 'A={{ op://v/a\n}}', []],
		['not a 1Password reference', 'A={{ VALUE }}', []],
	])('%s', (_, content, expected) => {
		expect(findTemplateReferences(content)).toEqual(expected);
	});
});

describe('renderTemplate', () => {
	it('replaces every reference with its value', () => {
		const values = new Map([['op://v/db/user', 'app'], ['op://v/db/password', 'p@ss\'"$word']]);

		expect(renderTemplate('URL=postgres://{{ op://v/db/user }}:{{op://v/db/password}}@db\n', values))
			.toBe('URL=postgres://app:p@ss\'"$word@db\n');
	});

	it('a reference without a value is an error', () => {
		expect(() => renderTemplate('A={{ op://v/a/b }}', new Map()))
			.toThrow(expect.objectContaining({ code: 'operations.one-password.missing-value', details: { reference: 'op://v/a/b' } }));
	});
});
