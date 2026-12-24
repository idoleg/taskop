import type { Duration } from 'taskop-core';

export interface AptUpdateOptions {
	// a newer successful `apt-get update` is fresh enough: '1h' by default, `0` — always update
	readonly cacheValidTime?: Duration;
}
