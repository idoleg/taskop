import type { StepResult } from 'taskop-core';

export interface TimezoneApi {
	/**
	 * Sets the time zone with `timedatectl`, by its tz database name. Without timedated the current zone is unknown,
	 * and setting it fails with the `timedatectl` error.
	 * @example
	 * await timezone(ctx).set('UTC');
	 */
	set: (name: string) => Promise<StepResult>;
}
