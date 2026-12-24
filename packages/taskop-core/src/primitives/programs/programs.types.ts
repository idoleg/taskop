export interface ProgramsRequireOptions {
	// who needs them, for the error: 'probe.certificate'
	readonly by: string;
}

export interface ProgramsApi {
	// `command -v` on the host, cached for the host for the whole run
	has: (name: string) => Promise<boolean>;
	// fails with `MissingProgramsError` naming every missing program; how to install them is up to the config
	require: (names: readonly string[], options: ProgramsRequireOptions) => Promise<void>;
}
