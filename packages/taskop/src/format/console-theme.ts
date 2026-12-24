import picocolors from 'picocolors';

import type { ColorName, ConsoleTheme, ConsoleThemeOptions } from './console-theme.types.ts';
import { formatDuration } from './format-duration.ts';
import { NoHostLabel, SpinnerFrameColor, StatusColors, StatusSymbols } from './format.constants.ts';
import { pickHostColor } from './host-color.ts';

/** How the console paints runs and queries: statuses, durations and a color per host. */
export const createConsoleTheme = ({ colors: enabled, slowThresholdMs }: ConsoleThemeOptions): ConsoleTheme => {
	const colors = picocolors.createColors(enabled);
	const hostColors = new Map<string, ColorName>();

	// sorted: the same hosts get the same colors in any order
	const registerHosts = (hostNames: readonly string[]): void => {
		hostNames
			.toSorted()
			.filter((hostName) => !hostColors.has(hostName))
			.forEach((hostName) => {
				hostColors.set(hostName, pickHostColor(hostName, new Set(hostColors.values())));
			});
	};

	const paintHost = (hostName: string, text: string): string => {
		registerHosts([hostName]);

		return colors[hostColors.get(hostName) ?? 'reset'](text);
	};

	return {
		colors,
		symbol: (status) => colors[StatusColors[status]](StatusSymbols[status]),
		status: (status, text: string = status): string => colors[StatusColors[status]](text),
		duration: (durationMs): string => {
			const text = formatDuration(durationMs);

			return durationMs >= slowThresholdMs ? colors.yellow(text) : colors.dim(text);
		},
		host: (hostName): string => {
			if (hostName === undefined) {
				return colors.dim(`[${NoHostLabel}]`);
			}

			return paintHost(hostName, `[${hostName}]`);
		},
		hostName: (hostName): string => paintHost(hostName, hostName),
		registerHosts,
		spinnerFrame: colors[SpinnerFrameColor],
	};
};
