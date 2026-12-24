export interface UserEnsureOptions {
	readonly name: string;
	// supplementary groups, exactly these: missing ones are added, the rest removed; the groups must exist
	readonly groups?: readonly string[];
	// e.g. '/bin/bash'
	readonly shell?: string;
	// the whole `~/.ssh/authorized_keys`: a key left out of the list is removed from the file
	readonly authorizedKeys?: readonly string[];
}
