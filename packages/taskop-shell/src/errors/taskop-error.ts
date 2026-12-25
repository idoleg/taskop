import type { CodedText, TaskopText, TextParams } from './coded-text.types.ts';

/**
 * Base class for the errors of the taskop libraries: `message` is the code, everything the text needs is in `details`.
 * The text itself lives in `taskop`; `name` stays the name of the class, `instanceof` works as for any error.
 */
export abstract class TaskopError<Code extends string = string, Details extends TextParams = TextParams> extends Error {
	readonly code: Code;
	readonly details: Details;

	protected constructor(code: Code, details: Details, options?: ErrorOptions) {
		super(code, options);
		this.name = new.target.name;
		this.code = code;
		this.details = details;
	}
}

/** A coded text, not a string of user code: an object with a string `code`. */
export const isCodedText = (value: unknown): value is CodedText => (
	typeof value === 'object'
	&& value !== null
	&& !Array.isArray(value)
	&& typeof (value as { code?: unknown }).code === 'string'
);

/**
 * An error with a code and details: by shape, not `instanceof`, so an error of another copy of the package counts too.
 * A system error of Node has a `code` but no `details`, and is not one.
 */
export const isTaskopError = (value: unknown): value is TaskopError => (
	value instanceof Error
	&& typeof (value as { code?: unknown }).code === 'string'
	&& typeof (value as { details?: unknown }).details === 'object'
	&& (value as { details?: unknown }).details !== null
);

/** Turns an error into text for a log message or a list: a `TaskopError`'s code and details, any other error's message. */
export const errorText = (error: unknown): TaskopText => {
	if (isTaskopError(error)) {
		return { code: error.code, params: error.details };
	}

	return error instanceof Error ? error.message : String(error);
};
