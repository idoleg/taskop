import { describe, expect, it } from 'vitest';

import { createSecretMasker } from './secret-masker.ts';

describe('createSecretMasker', () => {
	it('masks every occurrence of a registered value', () => {
		const masker = createSecretMasker();

		masker.register('s3cr3t-token');

		expect(masker.mask('token=s3cr3t-token; again: s3cr3t-token')).toBe('token=***; again: ***');
	});

	it('masks values inside multi-line text', () => {
		const masker = createSecretMasker();

		masker.register('p@ss$word');

		expect(masker.mask('line 1\nexport PASSWORD=p@ss$word\nline 3')).toBe('line 1\nexport PASSWORD=***\nline 3');
	});

	it('masks each line of a multi-line secret, because output arrives line by line', () => {
		const masker = createSecretMasker();

		masker.register('-----BEGIN KEY-----\nMIIEvgIBADANBg\n-----END KEY-----');

		expect(masker.mask('MIIEvgIBADANBg')).toBe('***');
		expect(masker.mask('-----BEGIN KEY-----\nMIIEvgIBADANBg\n-----END KEY-----')).toBe('***');
	});

	it('masks a secret with a quote also as the text of a command quotes it', () => {
		const masker = createSecretMasker();

		masker.register(`it's-secret`);

		expect(masker.mask(`login --password 'it'\\''s-secret'`)).toBe(`login --password '***'`);
		expect(masker.mask(`it's-secret`)).toBe('***');
	});

	it('masks longer secrets first so that a shorter one does not leave a tail', () => {
		const masker = createSecretMasker();

		masker.register('abcd');
		masker.register('abcdefgh');

		expect(masker.mask('abcdefgh abcd')).toBe('*** ***');
	});

	it('does not register values shorter than 4 characters', () => {
		const masker = createSecretMasker();

		expect(masker.register('abc')).toBe(false);
		expect(masker.register('abcd')).toBe(true);
		expect(masker.mask('abc')).toBe('abc');
	});

	it('masks strings deep inside objects and arrays', () => {
		const masker = createSecretMasker();

		masker.register('10.0.0.1');

		expect(masker.maskDeep({
			type: 'host.connecting',
			connection: { host: '10.0.0.1', port: 22 },
			errors: [{ message: 'cannot reach 10.0.0.1' }],
		})).toEqual({
			type: 'host.connecting',
			connection: { host: '***', port: 22 },
			errors: [{ message: 'cannot reach ***' }],
		});
	});

	it('returns the same object when nothing is registered', () => {
		const event = { type: 'log', message: 'hello' };

		expect(createSecretMasker().maskDeep(event)).toBe(event);
	});
});
