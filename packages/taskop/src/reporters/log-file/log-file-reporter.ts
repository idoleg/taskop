import { mkdirSync } from 'node:fs';
import path from 'node:path';

import type { RunEvent, RunRequest } from 'taskop-core/client';

import { defineReporter } from '../define-reporter.ts';

import { createLogFileName, toRequestLabel } from './log-file-name.ts';
import { DefaultMaxFiles } from './log-file-reporter.constants.ts';
import type { LogFileReporterApi, LogFileReporterOptions } from './log-file-reporter.types.ts';
import { closeRunLog, openRunLog, removeOldLogs, writeEvent } from './run-log.ts';
import type { RunLog } from './run-log.ts';

/**
 * Writes a file per run of the source, a run or the whole session: NDJSON of events as they came from the bus, already masked.
 * Writes are synchronous, so the log is complete even when the process exits on the second Ctrl+C.
 * The file is named after the request of the run, which comes with `run.started`: the events before it wait in memory.
 */
export const createLogFileReporter = defineReporter<LogFileReporterOptions, LogFileReporterApi>((options) => {
	const {
		directory,
		maxFiles = DefaultMaxFiles,
		now = (): Date => new Date(),
	} = options;
	const logs = new Map<string, RunLog>();
	const waiting = new Map<string, RunEvent[]>();

	mkdirSync(directory, { recursive: true });

	const openLog = (runId: string, request: RunRequest): RunLog => {
		const log = openRunLog(path.join(directory, createLogFileName(now(), toRequestLabel(request))));

		logs.set(runId, log);
		removeOldLogs(directory, maxFiles);

		return log;
	};

	return {
		onEvent: (event): void => {
			const { runId } = event;
			let log = logs.get(runId);

			if (!log && (event.type === 'run.started' || event.type === 'run.rejected')) {
				log = openLog(runId, event.request);
			}

			if (!log) {
				waiting.set(runId, [...waiting.get(runId) ?? [], event]);

				return;
			}

			const events = [...waiting.get(runId) ?? [], event];

			waiting.delete(runId);

			try {
				events.forEach((waited) => writeEvent(log, waited));
			} catch (error) {
				// reported once by the event bus as a warning; the run goes on without the log
				closeRunLog(log);

				throw error;
			}

			if (event.type === 'run.finished' || event.type === 'run.rejected') {
				closeRunLog(log);
			}
		},
		onDispose: (): void => {
			logs.forEach(closeRunLog);
			waiting.clear();
		},
		api: {
			filePathOf: (runId): string | undefined => logs.get(runId)?.filePath,
		},
	};
});
