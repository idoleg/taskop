/** Where a console reporter writes: `process.stdout` fits, and so does any object with `write`. */
export interface ConsoleOutput {
	write: (text: string) => unknown;
	readonly isTTY?: boolean;
	readonly columns?: number;
}

/** Options of `createConsoleReporter`; only `output` is required, the rest follow from it. */
export interface ConsoleReporterOptions {
	readonly output: ConsoleOutput;
	// where the errors of a rejected run go, with colors of its own; `output` by default
	readonly errorOutput?: ConsoleOutput;
	// by default — whether the output is a TTY; otherwise plain text without a spinner and colors
	readonly interactive?: boolean;
	readonly colors?: boolean;
	// show read-only and quiet commands, their output and debug logs
	readonly verbose?: boolean;
	// list the slowest steps and commands in the report
	readonly slowest?: boolean;
	readonly slowThresholdMs?: number;
	readonly now?: () => number;
}
