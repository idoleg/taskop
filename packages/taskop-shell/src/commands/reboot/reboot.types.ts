/**
 * Debian's reboot-required mark and, with a `reason`, a line for it in `reasonsPath`: the caller's file, next to the
 * mark, so that it goes away with the reboot too.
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
