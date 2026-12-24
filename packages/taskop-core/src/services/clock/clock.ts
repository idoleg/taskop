export interface Clock {
	// wall-clock time for event timestamps
	now: () => number;
	// monotonic time for durations: not affected by system clock changes
	monotonic: () => number;
}

export const systemClock: Clock = {
	now: () => Date.now(),
	monotonic: () => performance.now(),
};

// Clocks as data: created where the events are, which may be another thread than the caller.
// `fixed` — `now()` is always `timestamp` and every duration is 0, so the output doesn't depend on time (tests).
export type ClockSpec = { readonly kind: 'fixed'; readonly timestamp: number } | { readonly kind: 'system' };

export const createClock = (spec: ClockSpec): Clock => (
	spec.kind === 'system' ? systemClock : { now: () => spec.timestamp, monotonic: () => 0 }
);
