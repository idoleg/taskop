export interface Mount {
	// `/dev/sda1`; a btrfs subvolume keeps its `[/@]`
	readonly source: string;
	// `ext4`, `overlay`
	readonly fsType: string;
	// `rw`, `noatime`, …
	readonly options: readonly string[];
}
