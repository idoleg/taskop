import type { ConsoleOutput } from '../console-reporter.types.ts';

// `[web1] ◐ base:packages`: the frame after the owner, where the lines of the host have their status symbol
export interface SpinnerLine {
	readonly owner?: string;
	readonly text: string;
}

export interface SpinnerOptions<State> {
	readonly output: ConsoleOutput;
	// asked on every frame with the last state, so timers in the text stay live; `undefined` hides the spinner
	readonly text: (state: State) => SpinnerLine | undefined;
	readonly paintFrame?: (frame: string) => string;
	readonly intervalMs?: number;
}

export interface Spinner<State> {
	// nothing is drawn before the first state
	update: (state: State) => void;
	// writes above the spinner line, then redraws it
	write: (text: string) => void;
	stop: () => void;
}
