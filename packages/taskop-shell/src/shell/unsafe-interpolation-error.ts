import { TaskopError } from '../errors/index.ts';
import type { UnsafeInterpolationCode } from '../errors/index.ts';

import type { UnsafeShellContext } from './shell-context.types.ts';

const Codes: Readonly<Record<UnsafeShellContext, UnsafeInterpolationCode>> = {
	'single-quotes': 'shell.interpolation.single-quotes',
	'double-quotes': 'shell.interpolation.double-quotes',
	'comment': 'shell.interpolation.comment',
	'heredoc': 'shell.interpolation.heredoc',
};

/**
 * A value in a template position where its quoting doesn't hold: inside quotes, a comment or a heredoc of the literal.
 * Thrown while the command is built, whatever the value is, so a test with any value catches it.
 */
export class UnsafeInterpolationError extends TaskopError<UnsafeInterpolationCode, { readonly position: number }> {
	readonly position: number;
	readonly context: UnsafeShellContext;

	public constructor(position: number, context: UnsafeShellContext) {
		super(Codes[context], { position });
		this.position = position;
		this.context = context;
	}
}
