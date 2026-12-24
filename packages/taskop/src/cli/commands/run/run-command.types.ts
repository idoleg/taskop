import type { CommonOptions, ModeOptions, ReportOptions, SelectionOptions } from '../../cli.types.ts';

export interface RunCommandOptions extends CommonOptions, SelectionOptions, ModeOptions, ReportOptions {
	readonly yes?: boolean;
}
