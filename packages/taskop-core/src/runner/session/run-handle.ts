import { TaskopError } from 'taskop-shell/errors';

import type { RunEvent, RunEventBus, RunEventListener, RunResult } from '../../run-model/index.ts';

export interface RunHandle {
	readonly runId: string;
	// listeners added right after `startRun` get every event, starting with `run.created`: the run starts on the next tick
	subscribe: (listener: RunEventListener) => () => void;
	// the same events as an async iterable, from the moment iterating starts, like `subscribe`; it ends after
	// `run.finished` or `run.rejected`. Iterating a finished run is an error: the events are gone, the outcome is in `getResult`
	readonly events: AsyncIterable<RunEvent>;
	// rejects with `PlanError` when the run was rejected (`run.rejected`). A function, not a promise: a caller that only
	// listens to the events gets no unhandled rejection
	getResult: () => Promise<RunResult>;
	// the same as aborting the signal passed to `startRun`
	abort: () => void;
}

const isLastEvent = (event: RunEvent): boolean => event.type === 'run.finished' || event.type === 'run.rejected';

/** Iterating the events of a finished run: they are gone, the outcome is in `getResult()`. */
export class RunFinishedError extends TaskopError<'core.run.finished', { readonly runId: string }> {
	public constructor(runId: string) {
		super('core.run.finished', { runId });
	}
}

const createEventStream = (runId: string, bus: RunEventBus): AsyncIterable<RunEvent> => {
	let runFinished = false;

	bus.subscribe((event) => {
		if (isLastEvent(event)) {
			runFinished = true;
		}
	});

	return {
		[Symbol.asyncIterator]: (): AsyncIterator<RunEvent> => {
			if (runFinished) {
				throw new RunFinishedError(runId);
			}

			const buffered: RunEvent[] = [];
			let wake: (() => void) | undefined;
			let finished = false;
			const unsubscribe = bus.subscribe((event) => {
				buffered.push(event);

				if (isLastEvent(event)) {
					finished = true;
				}

				wake?.();
			});

			const next = async (): Promise<IteratorResult<RunEvent>> => {
				const event = buffered.shift();

				if (event) {
					return { value: event, done: false };
				}

				if (finished) {
					unsubscribe();

					return { value: undefined, done: true };
				}

				await new Promise<void>((resolve) => {
					wake = resolve;
				});
				wake = undefined;

				return next();
			};

			return {
				next,
				return: async (): Promise<IteratorResult<RunEvent>> => {
					unsubscribe();

					return Promise.resolve({ value: undefined, done: true });
				},
			};
		},
	};
};

export const createRunHandle = (runId: string, bus: RunEventBus, result: Promise<RunResult>, abort: () => void): RunHandle => ({
	runId,
	subscribe: bus.subscribe,
	events: createEventStream(runId, bus),
	getResult: async () => result,
	abort,
});
