import type { ShellPart } from './raw-shell.types.ts';
import { ShellArgumentError } from './shell-argument-error.ts';
import { unsafeContextsAt } from './shell-context.ts';
import { UnsafeInterpolationError } from './unsafe-interpolation-error.ts';

// Stands for a value in the code the check reads: it means nothing to the check and doesn't split a word.
const Placeholder = '%';

/**
 * Throws `ShellArgumentError` for a value with NUL and `UnsafeInterpolationError` for the first value in a place where
 * it doesn't work, numbered by `positions` (the template's `${}`), by default by its own order.
 */
export const checkShellParts = (parts: readonly ShellPart[], positions?: readonly number[]): void => {
	const pieces: string[] = [];
	// where each value stands in the code → its number for the error
	const offsets = new Map<number, number>();
	let length = 0;

	parts.forEach((part) => {
		const piece = part.kind === 'code' ? part.text : Placeholder;

		if (part.kind === 'value') {
			const position = positions?.[offsets.size] ?? offsets.size + 1;

			if (part.value.includes('\0')) {
				throw new ShellArgumentError('shell.value.nul', { position });
			}

			offsets.set(length, position);
		}

		pieces.push(piece);
		length += piece.length;
	});

	// a command without values is run as it is written
	if (offsets.size === 0) {
		return;
	}

	const contexts = unsafeContextsAt(pieces.join(''), new Set(offsets.keys()));

	offsets.forEach((position, offset) => {
		const context = contexts.get(offset);

		if (context !== undefined) {
			throw new UnsafeInterpolationError(position, context);
		}
	});
};
