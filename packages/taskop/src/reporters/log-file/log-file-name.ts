import type { RunRequest } from 'taskop-core/client';

import { LabelLength, LogExtension } from './log-file-reporter.constants.ts';

const toFileLabel = (label: string): string => (
	label
		.replaceAll(/[^A-Za-z0-9._+-]+/g, '_')
		.replaceAll(/^_+|_+$/g, '')
		.slice(0, LabelLength) || 'run'
);

/** `<ISO time>-<label>.ndjson`. ISO time sorts the same as it was written, so the oldest logs are first by name. */
export const createLogFileName = (date: Date, label: string): string => (
	`${date.toISOString().replaceAll(':', '-')}-${toFileLabel(label)}${LogExtension}`
);

/** What a run is named after: its selectors joined with `+`, or `exec`. */
export const toRequestLabel = (request: RunRequest): string => (
	request.kind === 'exec' ? 'exec' : request.selection.selectors.join('+')
);
