import type { RunEvent, RunHandle } from 'taskop-core/client';

/** What a reporter subscribes to: a run or the whole session of the facade, both give the events of their runs. */
export type RunEventSource = Pick<RunHandle, 'subscribe'>;

/** A subscribed reporter: `dispose` unsubscribes it and frees what it holds; its creator calls it, even after a failed run. */
export interface Reporter {
	dispose: () => void;
}

/** What the `setup` of `defineReporter` returns: the event handler and, optionally, cleanup and an API of its own. */
export interface ReporterDefinition<Api extends object> {
	// a thrown error is reported by the event bus as a warning, the run goes on
	readonly onEvent: (event: RunEvent) => void;
	// called once the reporter is unsubscribed: no event comes after it
	readonly onDispose?: () => void;
	// what the consumer gets besides `dispose`
	readonly api?: Api;
}

/** A reporter made with `defineReporter`, called as `reporter(source, options)`: it subscribes at once. */
export type ReporterFactory<Options, Api extends object = Record<never, never>> = (
	source: RunEventSource,
	options: Options,
) => Api & Reporter;

/**
 * Creates a reporter: every reporter is made with this function and is called as `reporter(source, options)`.
 * `setup` runs before the subscription, once per reporter: its closure holds the state of the reporter.
 *
 * Whoever created a reporter calls `dispose` when it is no longer needed, even if the run failed. The end of a run can't
 * replace it: the source of a session goes on with the next runs, and a run that didn't reach `run.finished` leaves
 * the reporter with what it holds — the spinner on the screen, open log files, events waiting for their file.
 *
 * @example
 * export const createJsonReporter = defineReporter((options: JsonReporterOptions) => ({
 * 	onEvent: (event) => options.output.write(`${JSON.stringify(event)}\n`),
 * }));
 */
export const defineReporter = <Options, Api extends object = Record<never, never>>(
	setup: (options: Options) => ReporterDefinition<Api>,
): ReporterFactory<Options, Api> => (source, options) => {
	const { onEvent, onDispose, api } = setup(options);
	const unsubscribe = source.subscribe(onEvent);

	return {
		...api as Api,
		dispose: (): void => {
			unsubscribe();
			onDispose?.();
		},
	};
};
