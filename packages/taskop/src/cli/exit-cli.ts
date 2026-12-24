import { Socket } from 'node:net';
import type { Readable, Writable } from 'node:stream';
import { setImmediate } from 'node:timers/promises';

import { cliText } from '../messages/index.ts';
import type { ConsoleOutput } from '../reporters/index.ts';

/** What the end of the CLI takes from the process: `index.ts` gives the real one, tests their own. */
export interface ExitCliOptions {
	readonly stderr: ConsoleOutput;
	// what the CLI holds itself, its stdin, stdout and stderr: `stdioResources`
	readonly ownResources: readonly string[];
	// `process.getActiveResourcesInfo`
	readonly getActiveResourcesInfo: () => readonly string[];
	// ends the process at once; called only when something is left
	readonly exit: (code: number) => Promise<void> | void;
}

/**
 * The resources of stdio as `process.getActiveResourcesInfo()` names them: a TTY is `TTYWrap`, a pipe `PipeWrap`,
 * a file nothing. A stream is counted once it exists: `main` creates all three at the start.
 */
export const stdioResources = (streams: readonly (Readable | Writable)[]): string[] =>
	streams.flatMap((stream) => {
		if ('isTTY' in stream && stream.isTTY === true) {
			return ['TTYWrap'];
		}

		return stream instanceof Socket ? ['PipeWrap'] : [];
	});

// by count: a second `PipeWrap` is not stdout, it is a pipe a task left open
const subtractResources = (active: readonly string[], own: readonly string[]): string[] => {
	const ownLeft = new Map<string, number>();

	own.forEach((resource) => ownLeft.set(resource, (ownLeft.get(resource) ?? 0) + 1));

	return active.filter((resource) => {
		const left = ownLeft.get(resource) ?? 0;

		if (left === 0) {
			return true;
		}

		ownLeft.set(resource, left - 1);

		return false;
	});
};

const drain = async (stream: Writable): Promise<void> => new Promise((resolve) => {
	stream.write('', () => resolve());
});

/** `process.exit` once `streams` have written what they hold: a pipe is written asynchronously on macOS, the report would be cut. */
export const exitProcess = async (code: number, streams: readonly Writable[]): Promise<void> => {
	await Promise.all(streams.map(drain));
	process.exit(code);
};

/**
 * After the final report and the closed connections: what still keeps the event loop alive besides stdio is a timer
 * or a socket user code didn't close. Then a warning goes to stderr (not to the log: the run is over) and the process
 * exits with the code of the run instead of hanging, or crashing when such a timer touches an expired `ctx`.
 * Only for `isolation: 'none'`: a worker takes what it holds with it when it is terminated.
 */
export const exitIfHanging = async (exitCode: number, options: ExitCliOptions): Promise<void> => {
	// a closed handle leaves the list in the next turn of the loop
	await setImmediate();

	const hanging = subtractResources(options.getActiveResourcesInfo(), options.ownResources);

	if (hanging.length === 0) {
		return;
	}

	options.stderr.write(`${cliText('cli.session.hanging-resources', { resources: hanging })}\n`);
	await options.exit(exitCode);
};
