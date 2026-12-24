import { stripVTControlCharacters } from 'node:util';

import { truncate } from '../../../format/index.ts';

import {
	ClearLine,
	DefaultColumns,
	MinSpinnerTextWidth,
	SpinnerFrames,
	SpinnerFrameWidth,
} from '../console-reporter.constants.ts';

import type { Spinner, SpinnerOptions } from './spinner.types.ts';

/**
 * A live line at the bottom of the output: everything written through it goes above the line.
 * Not the spinner of @clack/prompts: it puts stdin into raw mode and exits with 0 on Ctrl+C, so the run
 * would never be aborted and ssh sockets would stay open. Here Ctrl+C stays a regular SIGINT.
 */
export const createSpinner = <State>({
	output,
	text,
	paintFrame = (frame): string => frame,
	intervalMs = 80,
}: SpinnerOptions<State>): Spinner<State> => {
	let state: State | undefined;
	let frameIndex = 0;
	let drawn = false;
	let stopped = false;

	const clear = (): void => {
		if (drawn) {
			output.write(ClearLine);
			drawn = false;
		}
	};

	const draw = (): void => {
		if (stopped || state === undefined) {
			return;
		}

		const current = text(state);

		if (current === undefined) {
			return;
		}

		const ownerPrefix = current.owner === undefined ? '' : `${current.owner} `;
		// a wrapped line can't be cleared with `\r`; the colors of the owner take no columns
		const ownerWidth = stripVTControlCharacters(ownerPrefix).length;
		const width = Math.max((output.columns ?? DefaultColumns) - SpinnerFrameWidth - ownerWidth, MinSpinnerTextWidth);

		output.write(`${ownerPrefix}${paintFrame(SpinnerFrames[frameIndex])} ${truncate(current.text, width)}`);
		drawn = true;
	};

	const refresh = (): void => {
		clear();
		draw();
	};

	const timer = setInterval(
		() => {
			frameIndex = (frameIndex + 1) % SpinnerFrames.length;
			refresh();
		},
		intervalMs,
	);

	timer.unref();

	return {
		update: (nextState): void => {
			state = nextState;
			refresh();
		},
		write: (chunk): void => {
			clear();
			output.write(chunk);
			draw();
		},
		stop: (): void => {
			clearInterval(timer);
			clear();
			stopped = true;
		},
	};
};
