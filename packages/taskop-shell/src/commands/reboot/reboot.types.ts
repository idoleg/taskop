/**
 * The mark of Debian and, with a `reason`, a line of it in `reasonsPath`: a file of the caller, next to the mark, so that
 * it goes away with the reboot too.
 */
export interface RebootMarkArgs {
	readonly reasonsPath: string;
	readonly reason?: string;
}

export interface RebootRequiredFile {
	readonly required: boolean;
	// from `/run/reboot-required.pkgs`, without repeats
	readonly packages: readonly string[];
}
