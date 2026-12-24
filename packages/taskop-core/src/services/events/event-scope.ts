import type { EventSink } from './event-bus.ts';
import type { EventLocation, ScopedEvent, ScopedEventInput, WithoutEnvelope } from './event.types.ts';

export interface Counter {
	next: () => number;
}

export const createCounter = (): Counter => {
	let last = 0;

	return {
		next: (): number => {
			last += 1;

			return last;
		},
	};
};

export interface EventScope {
	readonly location: EventLocation;
	// adds the location of the context, so a primitive never has to know where it was called
	emit: (event: ScopedEventInput) => void;
	// step ids are numbered per context: a task on a host starts from 1
	nextStepId: () => number;
	// command ids are unique in the whole run
	nextCommandId: () => number;
}

export interface EventScopeOptions {
	bus: EventSink<ScopedEvent>;
	location: EventLocation;
	commandIds: Counter;
}

// Only the fields that are set: `local` in RunContext gives events without `hostName` at all.
const definedFields = (location: EventLocation): EventLocation =>
	Object.fromEntries(Object.entries(location).filter(([, value]) => value !== undefined));

export const createEventScope = ({ bus, location, commandIds }: EventScopeOptions): EventScope => {
	const stepIds = createCounter();
	const fields = definedFields(location);

	return {
		location,
		// step events need a host; `runStep` emits them only when the location has one
		emit: (event) => bus.emit({ ...fields, ...event } as WithoutEnvelope<ScopedEvent>),
		nextStepId: stepIds.next,
		nextCommandId: commandIds.next,
	};
};
