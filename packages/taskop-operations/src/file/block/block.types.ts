import type { FileLineState } from '../line/line.types.ts';

// Like `blockinfile` in Ansible: the block lives between `# BEGIN taskop: <name>` and `# END taskop: <name>`.
// The file must exist, its mode and owner are kept.
export interface FileBlockOptions {
	readonly path: string;
	// unique within the file: blocks with different names live side by side
	readonly name: string;
	// lines between the markers; ignored for `absent`
	readonly content?: string;
	// comment prefix of the markers, '#' by default
	readonly comment?: string;
	// `present` (by default): appends the block or replaces its content; `absent`: removes it with the markers
	readonly state?: FileLineState;
}
