import type { StepStatus } from 'taskop-core/client';

import type { ColorName } from './console-theme.types.ts';

export const DefaultSlowThresholdMs = 10_000;
// the owner of lines outside of any host: `local(ctx)` in RunContext, a check of the whole run
export const NoHostLabel = 'local';

//// Tables

export const TableColumnGap = '  ';
// `ab…`: narrower says nothing
export const MinTableColumnWidth = 3;
// the last column wraps instead of being cut, but not into a column of single words
export const MinTableLastColumnWidth = 16;

//// Theme

export const StatusSymbols: Readonly<Record<StepStatus, string>> = {
	'ok': '✓',
	'changed': '✓',
	'would-change': '~',
	'skipped': '-',
	'failed': '✗',
};

export const StatusColors: Readonly<Record<StepStatus, ColorName>> = {
	'ok': 'green',
	'changed': 'yellow',
	'would-change': 'cyan',
	'skipped': 'dim',
	'failed': 'red',
};

// red and yellow are left for statuses
export const HostColors: readonly ColorName[] = [
	'cyan',
	'magenta',
	'blue',
	'green',
	'cyanBright',
	'magentaBright',
	'blueBright',
	'greenBright',
];

export const SpinnerFrameColor: ColorName = 'magenta';
