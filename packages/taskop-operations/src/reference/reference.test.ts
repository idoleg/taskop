import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { findUnpublishableText } from './markdown.test-utils.ts';
import { readOperationSources, renderOperationReference } from './operation-reference.test-utils.ts';

const packageRoot = fileURLToPath(new URL('../..', import.meta.url));
const sources = readOperationSources(packageRoot);

describe('REFERENCE.md', () => {
	const reference = renderOperationReference(sources);

	it('every operation and every method of its API has JSDoc', () => {
		const undocumented = sources.operations.flatMap(({ values, interfaces }) => [
			...values.filter(({ doc }) => !doc?.text).map(({ name }) => name),
			...interfaces.flatMap(({ name, members }) => members.filter(({ doc }) => !doc?.text).map((member) => `${name}.${member.name}`)),
		]);

		expect(undocumented, `without a /** */ JSDoc: ${undocumented.join(', ')}`).toEqual([]);
	});

	it('every `@example` compiles against the package', () => {
		expect(sources.exampleErrors, `fix the examples:\n${sources.exampleErrors.join('\n')}`).toEqual([]);
	});

	it('every error code belongs to an operation: `operations.<folder>.*`', () => {
		expect(sources.orphanErrorCodes).toEqual([]);
	});

	it('every error code is thrown by a method or a helper, by the code it reaches', () => {
		expect(sources.unattributedErrorCodes).toEqual([]);
	});

	it('holds no section signs or Cyrillic text', () => {
		expect(findUnpublishableText(reference)).toEqual([]);
	});

	it('is up to date: `vitest -u` rewrites it', async () => {
		await expect(reference).toMatchFileSnapshot('../../REFERENCE.md');
	});
});
