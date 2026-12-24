export interface TimeSettings {
	// `Etc/UTC`, `Europe/Berlin`
	readonly timezone: string;
	// time synchronization is on
	readonly ntp: boolean;
	// the clock is synchronized now
	readonly ntpSynchronized: boolean;
}
