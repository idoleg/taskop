/** What `uname` says about the host. */
export interface Uname {
	// the hostname the kernel knows, as `hostname` prints it
	readonly nodename: string;
	// `6.8.0-45-generic`
	readonly kernelRelease: string;
	// `aarch64`, `x86_64`: the architecture of the kernel, not the name of dpkg
	readonly machine: string;
}
