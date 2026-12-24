export interface DiskUsage {
	readonly path: string;
	readonly totalBytes: number;
	readonly usedBytes: number;
	// available to a regular user: the blocks reserved for root are not counted
	readonly freeBytes: number;
	// of what a regular user can take (`used + free`), 0–100
	readonly freePercent: number;
}
