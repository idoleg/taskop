import { isTaskopError } from 'taskop-shell/errors';
import type { TaskopText, TextParams } from 'taskop-shell/errors';

/**
 * An error as data, for events and results: a coded error keeps its `code` and `details`, `message` is the code then.
 * `cause` is the serialized `cause` of the error, so a client can show what the error wraps.
 */
export interface SerializedError {
	readonly name: string;
	readonly message: string;
	readonly code?: string;
	readonly details?: TextParams;
	readonly cause?: SerializedError;
}

// a cycle of causes, or an absurdly deep chain, stops here
const MaxCauseDepth = 5;

export const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const serializeAt = (error: unknown, depth: number): SerializedError => {
	if (!(error instanceof Error)) {
		return { name: 'Error', message: String(error) };
	}

	const cause = error.cause === undefined || depth >= MaxCauseDepth ? undefined : serializeAt(error.cause, depth + 1);

	if (isTaskopError(error)) {
		return { name: error.name, message: error.message, code: error.code, details: error.details, cause };
	}

	return { name: error.name, message: error.message, cause };
};

export const serializeError = (error: unknown): SerializedError => serializeAt(error, 0);

/** Turns a serialized error into text: its code and details, or the message of an error without a code. */
export const serializedErrorText = (error: SerializedError): TaskopText => {
	if (error.code === undefined) {
		return error.message;
	}

	return { code: error.code, params: error.details ?? {} };
};
