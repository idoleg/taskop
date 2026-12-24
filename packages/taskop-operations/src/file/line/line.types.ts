// `file.block` takes the same states
export type FileLineState = 'absent' | 'present';

// Like `lineinfile` in Ansible; the file must exist, its mode and owner are kept.
export interface FileLineOptions {
	readonly path: string;
	readonly line: string;
	// `present`: replaces the last matching line, appends `line` when none matches; `absent`: removes every match.
	// Without `match` the line itself is looked for.
	readonly match?: RegExp;
	// 'present' by default
	readonly state?: FileLineState;
}
