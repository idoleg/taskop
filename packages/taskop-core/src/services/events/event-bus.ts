import { errorText } from 'taskop-shell/errors';

import type { CoreText } from '../../shared/index.ts';
import type { Clock } from '../clock/index.ts';
import type { SecretMasker } from '../secret-masker.ts';

import type { BusEvent, LogEvent, WithoutEnvelope } from './event.types.ts';

export type EventListener<Event extends BusEvent> = (event: Event) => void;

// Generic over the events so the services don't depend on the whole `RunEvent` of `run-model`.
export interface EventBus<Event extends BusEvent> {
	emit: (event: WithoutEnvelope<Event>) => void;
	subscribe: (listener: EventListener<Event>) => () => void;
}

// What a part that only emits needs of the bus: a bus of a wider set of events fits it.
export type EventSink<Event extends BusEvent> = Pick<EventBus<Event>, 'emit'>;

export interface EventBusOptions {
	runId: string;
	clock: Clock;
	masker: SecretMasker;
}

// The bus itself reports a failed listener with a `log` event, so the listeners get `log` events in any case.
// `never` by default: without the type argument the bus carries only `log`, not any object with a `type`.
export const createEventBus = <Event extends BusEvent = never>({ runId, clock, masker }: EventBusOptions): EventBus<Event | LogEvent> => {
	const listeners = new Set<EventListener<Event | LogEvent>>();

	const deliver = (event: Event | LogEvent): unknown[] => {
		const errors: unknown[] = [];

		[...listeners].forEach((listener) => {
			try {
				listener(event);
			} catch (error) {
				errors.push(error);
			}
		});

		return errors;
	};

	const envelope = (input: WithoutEnvelope<Event | LogEvent>): Event | LogEvent => (
		masker.maskDeep({ ...input, runId, timestamp: clock.now() } as Event | LogEvent)
	);

	const emit = (input: WithoutEnvelope<Event | LogEvent>): void => {
		const errors = deliver(envelope(input));

		// reported after the event reached every listener, so the order of events stays the same for all of them;
		// a listener that fails on the report itself is not reported again to avoid a loop
		errors.forEach((error) => {
			const message: CoreText = { code: 'core.log.listener-failed', params: { eventType: input.type, error: errorText(error) } };

			deliver(envelope({ type: 'log', level: 'warn', message }));
		});
	};

	const subscribe = (listener: EventListener<Event | LogEvent>): (() => void) => {
		listeners.add(listener);

		return () => {
			listeners.delete(listener);
		};
	};

	return { emit, subscribe };
};
