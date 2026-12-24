import type { CommandStartedEvent, RunEvent, RunState, SerializedError, StepStatus } from 'taskop-core/client';

import type { Colors, ConsoleTheme } from '../../../format/index.ts';

/** What the handlers of events share: the options of the renderer, what is remembered between events and the common lines. */
export interface RenderContext {
	readonly theme: ConsoleTheme;
	readonly colors: Colors;
	readonly verbose: boolean;
	readonly slowest: boolean;
	readonly columns?: () => number | undefined;
	readonly startedCommands: Map<number, CommandStartedEvent>;
	// a command is a step of its own: once it has run, its step is shown as the command line, not twice.
	// A command that didn't run (`creates`, `--check`) or ran only its condition keeps the step line.
	readonly commandSteps: Set<string>;
	// a nested step (`remote` inside `ensure`) and its commands are shown one level deeper than its parent
	readonly stepDepths: Map<string, number>;
	// `[web1] text`
	readonly line: (hostName: string | undefined, text: string) => string;
	// `✓ base:packages  changed  4.1s`
	readonly outcome: (label: string, status: StepStatus, durationMs: number, note?: string) => string;
	readonly errorLines: (hostName: string | undefined, error: SerializedError) => string[];
}

export type RenderHandler<Type extends RunEvent['type']> = (
	event: Extract<RunEvent, { type: Type }>,
	context: RenderContext,
	state: RunState,
) => readonly string[];

// optional: most events of a run print nothing, and frontends ignore event types they don't know
export type RenderHandlers = {
	readonly [Type in RunEvent['type']]?: RenderHandler<Type>;
};
