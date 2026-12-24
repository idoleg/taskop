import { errorText } from 'taskop-shell/errors';

import type { EventSink, LogEvent } from '../services/index.ts';
import type { CoreText } from '../shared/index.ts';

import { ContextExpiredError, stoppedContextOf } from './context-expired-error.ts';

// a cause chain is short; the limit only guards against a cycle of causes
const MaxCauseDepth = 10;

const causeChain = (error: unknown, depth: number = 0): Error[] => {
	if (depth > MaxCauseDepth || !(error instanceof Error)) {
		return [];
	}

	return [error, ...causeChain(error.cause, depth + 1)];
};

/**
 * The reason `ctx.signal` aborted with, in a rejection or its causes: work its context abandoned. A `ContextExpiredError`
 * of a call made after the end is not one.
 */
export const findStopReason = (reason: unknown): ContextExpiredError | undefined => (
	causeChain(reason).find((error): error is ContextExpiredError => (
		error instanceof ContextExpiredError && stoppedContextOf(error) !== undefined
	))
);

/**
 * Work a task, check or deferred action started without `await` and its end stopped (`ctx.signal`), one per run.
 * Node tells such a rejection as unhandled, the facade's listener hands it to `report`: a `log` warning of the run.
 */
export interface AbandonedWork {
	/** `true` — it was abandoned work: a warning of the run (once per error), after `close` handled quietly. */
	report: (reason: unknown) => boolean;
	/** The run has finished: its bus has no listeners left. */
	close: () => void;
}

export const createAbandonedWork = (bus: EventSink<LogEvent>): AbandonedWork => {
	// one rejection told twice (`void promise` twice) is one warning
	const reported = new WeakSet<Error>();
	let closed = false;

	const report = (reason: unknown): boolean => {
		const stopReason = findStopReason(reason);

		if (!stopReason) {
			return false;
		}

		if (closed || !(reason instanceof Error) || reported.has(reason)) {
			return true;
		}

		reported.add(reason);

		const { kind, hostName, taskId, actionName } = stopReason.details;
		const message: CoreText = {
			code: 'core.context.abandoned-work',
			params: { kind, hostName, taskId, actionName, error: errorText(reason) },
		};

		bus.emit({ type: 'log', level: 'warn', hostName, taskId, actionName, message });

		return true;
	};

	return {
		report,
		close: (): void => {
			closed = true;
		},
	};
};
