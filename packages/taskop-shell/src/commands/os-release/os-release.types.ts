export interface OsRelease {
	// `debian`, `ubuntu`
	readonly id: string;
	// `12`, `26.04`
	readonly versionId: string;
	// `bookworm`, `resolute`: the suite of third-party apt repositories
	readonly versionCodename: string;
	// `Debian GNU/Linux 12 (bookworm)`
	readonly prettyName: string;
}
