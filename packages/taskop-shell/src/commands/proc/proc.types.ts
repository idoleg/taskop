export interface Uptime {
	readonly seconds: number;
	// by the clock of the host
	readonly bootedAt: Date;
}

export interface Meminfo {
	readonly totalBytes: number;
	// `MemAvailable`: what can be taken without swapping, the page cache included
	readonly availableBytes: number;
	readonly swapTotalBytes: number;
}

export interface Load {
	// load average over 1, 5 and 15 minutes
	readonly average: {
		readonly one: number;
		readonly five: number;
		readonly fifteen: number;
	};
	readonly memory: {
		readonly totalBytes: number;
		// `MemAvailable`: what can be taken without swapping, the page cache included
		readonly availableBytes: number;
		// 0–100
		readonly availablePercent: number;
	};
}
