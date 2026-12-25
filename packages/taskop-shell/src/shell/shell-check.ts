import type { ShellPart, ValueReference } from './raw-shell.types.ts';
import { ShellArgumentError } from './shell-argument-error.ts';
import { shellContextsAt } from './shell-context.ts';
import type { ShellContext } from './shell-context.types.ts';
import { UnsafeInterpolationError } from './unsafe-interpolation-error.ts';

// Stands for a value in the code the lexer reads: the lexer gives `%` no meaning, and it is neither a name character
// nor a word boundary, so the words around it stay as they are.
const Placeholder = '%';

interface Skeleton {
	readonly code: string;
	// where each value part stands in `code`, in the order of the parts
	readonly offsets: readonly number[];
}

const skeletonOf = (parts: readonly ShellPart[]): Skeleton => {
	const pieces: string[] = [];
	const offsets: number[] = [];
	let length = 0;

	parts.forEach((part) => {
		const piece = part.kind === 'code' ? part.text : Placeholder;

		if (part.kind !== 'code') {
			offsets.push(length);
		}

		pieces.push(piece);
		length += piece.length;
	});

	return { code: pieces.join(''), offsets };
};

const referenceAt = (context: ShellContext | undefined, position: number): ValueReference => {
	if (context === 'code' || context === 'double-quotes') {
		return 'word';
	}

	if (context === 'heredoc-body') {
		return 'heredoc';
	}

	// fail closed: a position the lexer didn't reach is not known to be code
	throw new UnsafeInterpolationError(position, context ?? 'unknown');
};

/**
 * The reference `toScript` gives each value and script part of a `RawShell`, by where it lands in the whole code.
 * Throws `ShellArgumentError` for a value with NUL, `UnsafeInterpolationError` for the first value in a place it can't
 * vouch for, numbered by `positions` (the template's `${}`), by default by its own order.
 */
export const checkShellParts = (parts: readonly ShellPart[], positions?: readonly number[]): ValueReference[] => {
	const positionOf = (index: number): number => positions?.[index] ?? index + 1;
	const values = parts.filter((part) => part.kind !== 'code');

	values.forEach((part, index) => {
		if (part.kind === 'value' && part.value.includes('\0')) {
			throw new ShellArgumentError('shell.value.nul', { position: positionOf(index) });
		}
	});

	if (values.length === 0) {
		return [];
	}

	const { code, offsets } = skeletonOf(parts);
	const contexts = shellContextsAt(code, new Set(offsets));

	return offsets.map((offset, index) => referenceAt(contexts.get(offset), positionOf(index)));
};
