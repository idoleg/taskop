import { cliText } from '../messages/index.ts';

import { ExitCode } from './cli.constants.ts';

type SignalName = 'SIGINT' | 'SIGTERM';

export interface SignalTarget {
	on: (signal: SignalName, listener: () => void) => unknown;
	off: (signal: SignalName, listener: () => void) => unknown;
}

export interface InterruptOptions {
	readonly abort: () => void;
	readonly write: (text: string) => void;
	readonly exit?: (code: number) => void;
	readonly target?: SignalTarget;
}

const Signals: readonly SignalName[] = ['SIGINT', 'SIGTERM'];

/**
 * Listens for Ctrl+C and SIGTERM. The first signal aborts the run: commands stop and ssh sockets are closed.
 * The second one exits at once. Returns a function that stops listening.
 */
export const listenForInterrupts = ({
	abort,
	write,
	exit = (code): void => process.exit(code),
	target = process,
}: InterruptOptions): (() => void) => {
	let interrupted = false;

	const onSignal = (): void => {
		if (interrupted) {
			exit(ExitCode.Interrupted);

			return;
		}

		interrupted = true;
		write(`\n${cliText('cli.session.interrupt')}\n`);
		abort();
	};

	Signals.forEach((signal) => target.on(signal, onSignal));

	return () => {
		Signals.forEach((signal) => target.off(signal, onSignal));
	};
};
