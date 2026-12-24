import type picocolors from 'picocolors';
import type { StepStatus } from 'taskop-core/client';

export type Colors = ReturnType<typeof picocolors.createColors>;
export type Paint = Colors['red'];
export type ColorName = Exclude<keyof Colors, 'isColorSupported'>;

export interface ConsoleTheme {
	readonly colors: Colors;
	readonly symbol: (status: StepStatus) => string;
	// the status word, or `text` in the color of the status
	readonly status: (status: StepStatus, text?: string) => string;
	// slow durations are highlighted (`defaults.slowThresholdMs`)
	readonly duration: (durationMs: number) => string;
	// `[web1]`, the color depends on the name of the host; output without a host is `[local]`
	readonly host: (hostName: string | undefined) => string;
	// the name alone in the color of the host: the headers of queries
	readonly hostName: (hostName: string) => string;
	// hosts of one run get different colors while the palette lasts, whatever the order they are given in
	readonly registerHosts: (hostNames: readonly string[]) => void;
	readonly spinnerFrame: Paint;
}

export interface ConsoleThemeOptions {
	readonly colors: boolean;
	readonly slowThresholdMs: number;
}
