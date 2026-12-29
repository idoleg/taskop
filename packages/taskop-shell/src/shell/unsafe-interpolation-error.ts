import { TaskopError } from '../errors/index.ts';
import type { UnsafeInterpolationCode } from '../errors/index.ts';

import type { UnsafeShellContext } from './shell-context.types.ts';

/**
 * A value in a template position where it doesn't work as one exact word: inside single quotes, a comment, a heredoc
 * or arithmetic of the literal, or right after `\` or `$`. Thrown while the command is built, whatever the value is,
 * so a test with any value catches it.
 */
export class UnsafeInterpolationError extends TaskopError<UnsafeInterpolationCode, { readonly position: number }> {
	readonly position: number;
	readonly context: UnsafeShellContext;

	public constructor(position: number, context: UnsafeShellContext) {
		super(`shell.interpolation.${context}`, { position });
		this.position = position;
		this.context = context;
	}
}
