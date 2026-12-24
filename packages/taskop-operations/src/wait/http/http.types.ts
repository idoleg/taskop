import type { Duration } from 'taskop-core';

export interface WaitHttpOptions {
	readonly url: string;
	readonly status?: number;
	readonly timeout?: Duration;
	readonly interval?: Duration;
}
