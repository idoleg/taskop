import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { OperationError } from '../shared/index.ts';

import type { OnePasswordTemplate } from './one-password.types.ts';

// `{{ op://vault/item/field }}`; vault and item names may contain spaces, a reference never spans lines
const ReferencePattern = /\{\{[ \t]*(op:\/\/[^\n]+?)[ \t]*\}\}/g;

/** The `{{ op://vault/item/field }}` references of a template text: unique, in the order of the first occurrence. */
export const findTemplateReferences = (content: string): string[] => [
	...new Set([...content.matchAll(ReferencePattern)].map(([, reference]) => reference)),
];

export const toFilePath = (filePath: string | URL): string =>
	(filePath instanceof URL ? fileURLToPath(filePath) : path.resolve(filePath));

// Read at declaration, i.e. on import of the config: references are known before the run starts.
export const readTemplate = (filePath: string | URL): { template: OnePasswordTemplate; content: string } => {
	const resolvedPath = toFilePath(filePath);
	const content = readFileSync(resolvedPath, 'utf8');

	return { template: { path: resolvedPath, references: findTemplateReferences(content) }, content };
};

/** Puts the values into the references of a template text; a reference without a value is an error. */
export const renderTemplate = (content: string, values: ReadonlyMap<string, string>): string => (
	content.replaceAll(ReferencePattern, (_, reference: string) => {
		const value = values.get(reference);

		if (value === undefined) {
			throw new OperationError('operations.one-password.missing-value', { reference });
		}

		return value;
	})
);
