import { closeSync, openSync, readdirSync, rmSync, writeSync } from 'node:fs';
import path from 'node:path';

import type { RunEvent } from 'taskop-core/client';

import { LogExtension } from './log-file-reporter.constants.ts';

export interface RunLog {
	readonly filePath: string;
	descriptor: number | undefined;
}

export const openRunLog = (filePath: string): RunLog =>
	({ filePath, descriptor: openSync(filePath, 'a') });

export const closeRunLog = (log: RunLog): void => {
	if (log.descriptor !== undefined) {
		closeSync(log.descriptor);
		log.descriptor = undefined;
	}
};

/** Appends an event to the log of its run; a closed log takes nothing. */
export const writeEvent = (log: RunLog, event: RunEvent): void => {
	if (log.descriptor !== undefined) {
		writeSync(log.descriptor, `${JSON.stringify(event)}\n`);
	}
};

/** Keeps the newest `maxFiles` logs of the directory. */
export const removeOldLogs = (directory: string, maxFiles: number): void => {
	const logs = readdirSync(directory).filter((name) => name.endsWith(LogExtension)).sort();

	logs
		.slice(0, Math.max(logs.length - maxFiles, 0))
		.forEach((name) => {
			rmSync(path.join(directory, name), { force: true });
		});
};
