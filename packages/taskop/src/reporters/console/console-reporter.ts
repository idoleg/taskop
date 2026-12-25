import picocolors from 'picocolors';
import { createRunState, reduceRunState } from 'taskop-core/client';
import type { RunEvent, RunState } from 'taskop-core/client';

import { createConsoleTheme, DefaultSlowThresholdMs } from '../../format/index.ts';

import { defineReporter } from '../define-reporter.ts';

import { ConsoleReporterRunError } from './console-reporter-run.error.ts';
import type { ConsoleReporterOptions } from './console-reporter.types.ts';
import { createConsoleRenderer } from './render/console-renderer.ts';
import { formatRejectedRun } from './render/format/format-plan.ts';
import { spinnerText } from './spinner/spinner-text.ts';
import { createSpinner } from './spinner/spinner.ts';

/**
 * Shows one run in the terminal: lines of its events with host prefixes, a spinner of what runs now and the final report.
 * Without a TTY — plain text without a spinner and colors.
 * One run per reporter: the spinner, the questions and the report of two runs in one terminal would mix.
 */
export const createConsoleReporter = defineReporter((options: ConsoleReporterOptions) => {
	const {
		output,
		errorOutput,
		verbose = false,
		slowest = false,
		slowThresholdMs = DefaultSlowThresholdMs,
		now = Date.now,
	} = options;
	const interactive = options.interactive ?? output.isTTY ?? false;
	const theme = createConsoleTheme({ colors: options.colors ?? interactive, slowThresholdMs });
	const renderer = createConsoleRenderer({
		theme,
		verbose,
		slowest,
		columns: () => (interactive ? output.columns : undefined),
	});
	let state: RunState = createRunState();
	const spinner = interactive
		? createSpinner<RunState>({
			output,
			text: (current) => spinnerText(current, now(), theme.host),
			paintFrame: theme.spinnerFrame,
		})
		: undefined;

	const renderEvent = (event: RunEvent): readonly string[] => (
		errorOutput && event.type === 'run.rejected' ? [] : renderer.render(event, state)
	);

	let shownRunId: string | undefined;

	return {
		onEvent: (event): void => {
			if (shownRunId === undefined) {
				shownRunId = event.runId;
			}

			// thrown into the event bus: it reports a failed listener as a warning, the run goes on
			if (event.runId !== shownRunId) {
				throw new ConsoleReporterRunError(shownRunId, event.runId);
			}

			state = reduceRunState(state, event);

			// before the lines and synchronously: the spinner must be gone before a prompt is drawn (`interaction.requested`)
			spinner?.update(state);

			const lines = renderEvent(event);

			// write the text with or without the spinner
			if (lines.length > 0) {
				const text = `${lines.join('\n')}\n`;

				if (spinner) {
					spinner.write(text);
				} else {
					output.write(text);
				}
			}

			if (event.type === 'run.finished' || event.type === 'run.rejected') {
				spinner?.stop();
			}

			if (errorOutput && event.type === 'run.rejected') {
				const colors = picocolors.createColors(errorOutput.isTTY ?? false);

				errorOutput.write(`${formatRejectedRun(event, colors).join('\n')}\n`);
			}
		},
		onDispose: (): void => {
			spinner?.stop();
		},
	};
});
