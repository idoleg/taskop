// Where a parser ran: `invoke` of the core adds the command, and the host unless it ran locally.
// Type aliases, not interfaces, all through: details must fit `TextParams`, and an interface has no index signature.
type OutputFormatPlace = {
	readonly command?: string;
	readonly hostName?: string;
};

type OutputFormatDetails<Own extends object = object> = Own & OutputFormatPlace;

/** What a value that can't go into a command was: its `typeof`, `null`, a nested array or `NaN`/`Infinity`. */
export type ShellValueType
	= | 'bigint'
		| 'boolean'
		| 'function'
		| 'nested-array'
		| 'non-finite-number'
		| 'null'
		| 'object'
		| 'string'
		| 'symbol'
		| 'undefined';

/**
 * The codes of `taskop-shell` and the details of each. None of them quotes the output of a command: it may hold
 * secrets, so the details carry only paths, field names, counts and line numbers.
 */
export type ShellErrorDetails = {
	readonly 'shell.output.not-json': OutputFormatDetails<{ readonly line?: number }>;
	// `errors` — paths and expectations of TypeBox, without values
	readonly 'shell.output.schema': OutputFormatDetails<{ readonly line?: number; readonly errors: string }>;
	readonly 'shell.output.few-fields': OutputFormatDetails<{ readonly line: number; readonly columns: number }>;
	readonly 'shell.output.not-number': OutputFormatDetails<{ readonly field: string }>;
	readonly 'shell.output.passwd-fields': OutputFormatDetails<{ readonly fields: number }>;
	readonly 'shell.output.missing-field': OutputFormatDetails<{ readonly field: string }>;
	readonly 'shell.output.missing-port': OutputFormatDetails<{ readonly line: number }>;
	readonly 'shell.output.unit-blocks': OutputFormatDetails<{ readonly blocks: number; readonly units: number }>;
	readonly 'shell.output.empty-boot-id': OutputFormatDetails;
	readonly 'shell.output.no-size-line': OutputFormatDetails;
	readonly 'shell.output.no-sha256': OutputFormatDetails;
	readonly 'shell.output.no-reboot-mark': OutputFormatDetails;
	readonly 'shell.output.no-filesystem': OutputFormatDetails;
	readonly 'shell.output.uname-fields': OutputFormatDetails;
	readonly 'shell.output.no-passwd-or-group': OutputFormatDetails;
	readonly 'shell.interpolation.single-quotes': { readonly position: number };
	readonly 'shell.interpolation.comment': { readonly position: number };
	readonly 'shell.interpolation.heredoc': { readonly position: number };
	readonly 'shell.interpolation.backticks': { readonly position: number };
	readonly 'shell.interpolation.escaped': { readonly position: number };
	readonly 'shell.interpolation.dollar': { readonly position: number };
	readonly 'shell.interpolation.tilde': { readonly position: number };
	readonly 'shell.interpolation.arithmetic': { readonly position: number };
	readonly 'shell.interpolation.parameter-expansion': { readonly position: number };
	readonly 'shell.interpolation.case': { readonly position: number };
	readonly 'shell.interpolation.unknown': { readonly position: number };
	readonly 'shell.value.nul': { readonly position: number };
	// `type` — `typeof` of the value, `null`, `nested-array` or `non-finite-number`
	readonly 'shell.value.type': { readonly position: number; readonly type: ShellValueType };
	readonly 'shell.programs.invalid-names': { readonly names: readonly string[] };
	readonly 'shell.archive.invalid-path': { readonly path: string };
};

export type ShellErrorCode = keyof ShellErrorDetails;

export type OutputFormatCode = Extract<ShellErrorCode, `shell.output.${string}`>;

export type UnsafeInterpolationCode = Extract<ShellErrorCode, `shell.interpolation.${string}`>;

export type ShellArgumentCode = Exclude<ShellErrorCode, OutputFormatCode | UnsafeInterpolationCode>;
