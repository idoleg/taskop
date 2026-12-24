import type { Clock } from './clock.ts';

export const FakeClockTimestamp = Date.UTC(2026, 0, 1);

export interface FakeClock extends Clock {
	advance: (milliseconds: number) => void;
}

// `now()` stays fixed so that event snapshots don't depend on the date; durations follow `advance()`.
export const createFakeClock = (timestamp: number = FakeClockTimestamp): FakeClock => {
	let monotonic = 0;

	return {
		now: () => timestamp,
		monotonic: () => monotonic,
		advance: (milliseconds): void => {
			monotonic += milliseconds;
		},
	};
};
