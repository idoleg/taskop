import type { Duration } from 'taskop-core';

export interface WaitPortOptions {
	readonly port: number;
	// on the host itself by default
	readonly host?: string;
	readonly timeout?: Duration;
	readonly interval?: Duration;
}
