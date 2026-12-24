// A deb822 `.sources` file, `Signed-By` is the downloaded key.
export interface AptRepositorySource {
	readonly uris: string;
	readonly suites: string;
	readonly components: string;
	// e.g. 'arm64' from `facts(ctx).arch`; all architectures of the host when absent
	readonly architectures?: string;
}

export interface AptRepositoryOptions {
	// file names: `/etc/apt/keyrings/<name>.asc` and `/etc/apt/sources.list.d/<name>.sources`
	readonly name: string;
	// an ASCII-armored key; it is downloaded once and not compared with the server afterwards
	readonly keyUrl: string;
	readonly source: AptRepositorySource;
}
