import type { Duration } from 'taskop-core';

export interface UntilOptions {
	readonly attempts: number;
	readonly delay: Duration;
	// for the error message: what was awaited
	readonly description?: string;
}
