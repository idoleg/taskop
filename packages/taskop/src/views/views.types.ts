import type { ConsoleTheme } from '../format/index.ts';

export interface ViewOptions {
	readonly theme: ConsoleTheme;
	// the width of the terminal; `undefined` — not a terminal, lines are not wrapped
	readonly columns?: number;
}
