export interface FileContentOptions {
	readonly path: string;
	readonly content: Buffer | string;
	// e.g. '0600'
	readonly mode?: string;
	// 'root' or 'root:root'
	readonly owner?: string;
	// receives the path of the written temporary file; failing keeps the original untouched
	readonly validate?: (temporaryPath: string) => Promise<unknown>;
	// keep the previous version as `<path>.<timestamp>.bak`
	readonly backup?: boolean;
}
