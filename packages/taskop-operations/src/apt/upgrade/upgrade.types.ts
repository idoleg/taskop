export interface AptUpgradeOptions {
	// `dist-upgrade`: may install and remove packages to follow changed dependencies (new kernels do)
	readonly full?: boolean;
}
