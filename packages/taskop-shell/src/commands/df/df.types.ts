/** Total, used and available space of the filesystem containing a path, in bytes. */
export interface DiskSpace {
	readonly totalBytes: number;
	readonly usedBytes: number;
	// available to a regular user: the blocks reserved for root are not counted
	readonly availableBytes: number;
}
