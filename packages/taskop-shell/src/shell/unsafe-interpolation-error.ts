import { TaskopError } from '../errors/index.ts';
import type { UnsafeInterpolationCode } from '../errors/index.ts';

import type { UnsafeShellContext } from './shell-context.types.ts';

const Codes: Readonly<Record<UnsafeShellContext, UnsafeInterpolationCode>> = {
	'single-quotes': 'shell.interpolation.single-quotes',
	'comment': 'shell.interpolation.comment',
	'heredoc': 'shell.interpolation.heredoc',
	'backticks': 'shell.interpolation.backticks',
	'escaped': 'shell.interpolation.escaped',
	'dollar': 'shell.interpolation.dollar',
	'tilde': 'shell.interpolation.tilde',
	'arithmetic': 'shell.interpolation.arithmetic',
	'parameter-expansion': 'shell.interpolation.parameter-expansion',
	'case': 'shell.interpolation.case',
	'unknown': 'shell.interpolation.unknown',
};

/**
 * A value in a template position where a reference to it wouldn't stay one exact word: inside single quotes, a comment,
 * a quoted heredoc, backticks, arithmetic or `${…}` of the literal, glued to `\`, `$` or `~`, or anywhere the lexer
 * can't vouch for. Thrown while the command is built, whatever the value is, so a test with any value catches it.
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
