import { Buffer } from 'node:buffer';
import { clearScreenDown, cursorTo, moveCursor } from 'node:readline';
import type { WriteStream } from 'node:tty';

import { isCancel } from '@clack/prompts';

const Escape = String.fromCharCode(27);

// `ESC[<n>A` up, `ESC[<n>B` down: clack redraws its frame with relative moves of sisteransi
const CursorMovePattern = new RegExp(`${Escape}\\[(\\d*)([AB])`, 'g');

interface RowTracker {
	readonly output: WriteStream;
	readonly rows: () => number;
}

const chunkText = (chunk: unknown): string => {
	if (typeof chunk === 'string') {
		return chunk;
	}

	if (chunk instanceof Uint8Array) {
		return Buffer.from(chunk).toString('utf8');
	}

	return '';
};

// How far down a prompt has moved the cursor. Relative moves and newlines only, so a frame that scrolled the terminal
// still counts right; after the prompt closes this is the height of its last frame.
const trackRows = (stream: WriteStream): RowTracker => {
	let rows = 0;

	const count = (chunk: unknown): void => {
		const text = chunkText(chunk);

		rows += text.split('\n').length - 1;
		[...text.matchAll(CursorMovePattern)].forEach(([, amount, direction]) => {
			rows += (direction === 'A' ? -1 : 1) * Number(amount || 1);
		});
	};

	const output = new Proxy(
		stream,
		{
			get: (target, key): unknown => {
				if (key === 'write') {
					return (chunk: unknown, ...rest: unknown[]): boolean => {
						count(chunk);

						return Reflect.apply(Reflect.get(target, key, target) as (...args: unknown[]) => boolean, target, [chunk, ...rest]);
					};
				}

				const value: unknown = Reflect.get(target, key, target);

				return typeof value === 'function' ? value.bind(target) : value;
			},
		},
	);

	return { output, rows: () => rows };
};

/**
 * A transient question draws into a tracked stdout and erases its answered frame, so steps of a navigation
 * replace each other instead of piling up.
 */
export const withTransient = async <Result>(
	transient: boolean | undefined,
	ask: (output: WriteStream | undefined) => Promise<Result>,
): Promise<Result> => {
	if (!transient) {
		return ask(undefined);
	}

	const tracker = trackRows(process.stdout);
	const answer = await ask(tracker.output);

	if (!isCancel(answer) && tracker.rows() > 0) {
		cursorTo(process.stdout, 0);
		moveCursor(process.stdout, 0, -tracker.rows());
		clearScreenDown(process.stdout);
	}

	return answer;
};
