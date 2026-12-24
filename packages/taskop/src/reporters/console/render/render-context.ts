import { renderError } from '../../../messages/index.ts';

import { StepIndent } from '../console-reporter.constants.ts';

import type { ConsoleRendererOptions } from './console-renderer.types.ts';
import type { RenderContext } from './render-handlers.types.ts';

export const createRenderContext = ({ theme, verbose, slowest, columns }: ConsoleRendererOptions): RenderContext => {
	const { colors } = theme;

	const line: RenderContext['line'] = (hostName, text) => `${theme.host(hostName)} ${text}`;

	return {
		theme,
		colors,
		verbose,
		slowest,
		columns,
		startedCommands: new Map(),
		commandSteps: new Set(),
		stepDepths: new Map(),
		line,
		outcome: (label, status, durationMs, note = '') => (
			`${theme.symbol(status)} ${label}  ${theme.status(status)}${note}  ${theme.duration(durationMs)}`
		),
		errorLines: (hostName, error) => (
			`${error.name}: ${renderError(error)}`
				.split('\n')
				.map((text) => line(hostName, colors.red(`${StepIndent}${text}`)))
		),
	};
};
