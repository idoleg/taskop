import type { RunEvent, RunState } from 'taskop-core/client';

import type { ConsoleTheme } from '../../../format/index.ts';

export interface ConsoleRendererOptions {
	readonly theme: ConsoleTheme;
	// show read-only and quiet commands, their output and debug logs
	readonly verbose: boolean;
	// list the slowest steps and commands in the report
	readonly slowest: boolean;
	// the width of the terminal, read on every table: it may be resized; `undefined` — no limit (a file or a pipe)
	readonly columns?: () => number | undefined;
}

export interface ConsoleRenderer {
	// lines for one event; `state` already includes the event
	readonly render: (event: RunEvent, state: RunState) => readonly string[];
}
