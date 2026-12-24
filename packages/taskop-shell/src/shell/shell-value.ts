import type { ShellValueType } from '../errors/index.ts';

import { RawShell } from './raw-shell.ts';
import { ShellArgumentError } from './shell-argument-error.ts';
import { quoteShellArgument } from './shell-quote.ts';

const describeValue = (value: unknown): ShellValueType => {
	if (value === null) {
		return 'null';
	}

	return Array.isArray(value) ? 'nested-array' : typeof value;
};

const formatScalar = (value: unknown, position: number): string => {
	if (value instanceof RawShell) {
		return value.text;
	}

	if (typeof value === 'number' && Number.isFinite(value)) {
		return String(value);
	}

	if (typeof value === 'string') {
		if (value.includes('\0')) {
			throw new ShellArgumentError('shell.value.nul', { position });
		}

		return quoteShellArgument(value);
	}

	throw new ShellArgumentError('shell.value.type', { position, type: describeValue(value) });
};

export const formatValue = (value: unknown, position: number): string => (
	Array.isArray(value)
		? value.map((item) => formatScalar(item, position)).join(' ')
		: formatScalar(value, position)
);

export const containsUnescaped = (value: unknown): boolean => (
	Array.isArray(value) ? value.some(containsUnescaped) : value instanceof RawShell && value.unescaped
);

export const bypassedOf = (value: unknown): readonly string[] => {
	if (Array.isArray(value)) {
		return value.flatMap(bypassedOf);
	}

	return value instanceof RawShell ? value.bypassed : [];
};

export const containsEscaped = (value: unknown): boolean => {
	if (Array.isArray(value)) {
		return value.some(containsEscaped);
	}

	return typeof value === 'string' || (value instanceof RawShell && value.escapedValues);
};

// What the context check reads in place of a value: a ready fragment is code and changes the context,
// a quoted value is one word. `offsets` — where the values whose context matters start.
export interface ValueSource {
	readonly code: string;
	readonly offsets: readonly number[];
}

// Any word character: it only has to keep the value a word for the lexer.
const ValuePlaceholder = 'v';

export const valueSource = (value: unknown): ValueSource => {
	const items: readonly unknown[] = Array.isArray(value) ? value : [value];

	return items.reduce<ValueSource>(
		(source, item, index) => {
			const separator = index === 0 ? '' : ' ';
			const offset = source.code.length + separator.length;

			if (item instanceof RawShell) {
				return {
					code: `${source.code}${separator}${item.text}`,
					offsets: item.escapedValues ? [...source.offsets, offset] : source.offsets,
				};
			}

			return typeof item === 'string'
				? { code: `${source.code}${separator}${ValuePlaceholder}`, offsets: [...source.offsets, offset] }
				: { code: `${source.code}${separator}${String(item)}`, offsets: source.offsets };
		},
		{ code: '', offsets: [] },
	);
};
