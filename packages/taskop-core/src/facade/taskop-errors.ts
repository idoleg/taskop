import { isTaskopError, TaskopError } from 'taskop-shell/errors';
import type { TextParams } from 'taskop-shell/errors';

import { ConfigLoadError } from '../config/load/config-load-error.ts';
import type { ConfigLoadCode } from '../config/load/config-load-error.ts';
import { ConfigValidationError } from '../config/validate/config-validation-error.ts';
import { PlanError } from '../plan/plan-error.ts';
import type { CoreIssue, CoreThrownErrorDetails } from '../shared/index.ts';

// Imports nothing but the error classes and types: both sides of a thread boundary rebuild the errors from it.

export type TaskopUnsupportedCode = 'core.facade.memory-in-worker' | 'core.facade.reload-unsupported' | 'core.facade.worker-unsupported';

/** What the chosen isolation of the facade can't do. */
export class TaskopUnsupportedError extends TaskopError<TaskopUnsupportedCode, Record<string, never>> {
	public constructor(code: TaskopUnsupportedCode) {
		super(code, {});
	}
}

/** `--hosts` names hosts or groups the config doesn't have. */
export class HostFilterError extends TaskopError<'core.plan.host-filter', { readonly errors: readonly CoreIssue[] }> {
	readonly errors: readonly CoreIssue[];

	public constructor(errors: readonly CoreIssue[]) {
		super('core.plan.host-filter', { errors });
		this.errors = errors;
	}
}

export type TaskopErrorName = 'ConfigLoadError' | 'ConfigValidationError' | 'HostFilterError' | 'TaskopUnsupportedError' | 'PlanError';

export interface SerializedTaskopError {
	readonly name: string;
	readonly message: string;
	readonly code?: string;
	readonly details?: TextParams;
}

// The details are the ones the class was made with: it is rebuilt from them as they are.
const TaskopErrors: Record<TaskopErrorName, (serialized: SerializedTaskopError) => Error> = {
	ConfigLoadError: ({ code, details }) => (
		new ConfigLoadError(code as ConfigLoadCode, details as CoreThrownErrorDetails[ConfigLoadCode])
	),
	ConfigValidationError: ({ details }) => new ConfigValidationError((details?.issues ?? []) as readonly CoreIssue[]),
	HostFilterError: ({ details }) => new HostFilterError((details?.errors ?? []) as readonly CoreIssue[]),
	TaskopUnsupportedError: ({ code }) => new TaskopUnsupportedError(code as TaskopUnsupportedCode),
	PlanError: ({ details }) => new PlanError((details?.errors ?? []) as readonly CoreIssue[]),
};

const isTaskopErrorName = (name: string): name is TaskopErrorName => Object.hasOwn(TaskopErrors, name);

export const serializeTaskopError = (error: unknown): SerializedTaskopError => {
	if (isTaskopError(error)) {
		return { name: error.name, message: error.message, code: error.code, details: error.details };
	}

	return error instanceof Error ? { name: error.name, message: error.message } : { name: 'Error', message: String(error) };
};

// An error of the facade comes back as its class, so `instanceof` works for the caller; any other — as `Error` with its name,
// and its code and details when it has them.
export const deserializeTaskopError = (serialized: SerializedTaskopError): Error => {
	if (isTaskopErrorName(serialized.name) && serialized.code !== undefined) {
		return TaskopErrors[serialized.name](serialized);
	}

	const error = Object.assign(new Error(serialized.message), { code: serialized.code, details: serialized.details });

	error.name = serialized.name;

	return error;
};
