import { inspect } from 'node:util';

import { reportAbandonedWork } from '../../context/index.ts';

import type { RejectionTarget, UnhandledRejectionsMode } from '../taskop.types.ts';

const Modes: readonly UnhandledRejectionsMode[] = ['throw', 'strict', 'warn', 'warn-with-error-code', 'none'];

const ModeOption = '--unhandled-rejections';

const isMode = (value: string): value is UnhandledRejectionsMode => Modes.some((mode) => mode === value);

// `--unhandled-rejections=warn` and `--unhandled-rejections warn`
const modeValues = (flags: readonly string[]): string[] => flags.flatMap((flag, index) => {
	if (flag.startsWith(`${ModeOption}=`)) {
		return [flag.slice(ModeOption.length + 1)];
	}

	if (flag === ModeOption) {
		return [flags[index + 1] ?? ''];
	}

	return [];
});

/**
 * The `--unhandled-rejections` mode of `NODE_OPTIONS` and the flags of node; the flags win, as in Node.
 * A mode set in a Node config file is not read.
 */
export const readRejectionsMode = (nodeOptions: string | undefined, execArgv: readonly string[]): UnhandledRejectionsMode => {
	const optionFlags = (nodeOptions ?? '').split(/\s+/).filter((flag) => flag !== '');
	const value = [...modeValues(optionFlags), ...modeValues(execArgv)].at(-1);

	if (value !== undefined && isMode(value)) {
		return value;
	}

	return 'throw';
};

const describeReason = (reason: unknown): string => {
	if (reason instanceof Error) {
		return reason.stack ?? reason.message;
	}

	return String(reason);
};

let processTarget: RejectionTarget | undefined;

/** `process` as a `RejectionTarget`, with the mode node was started with: one object, shared by every session. */
export const processRejections = (): RejectionTarget => {
	if (!processTarget) {
		processTarget = {
			on: (event, listener): unknown => process.on(event, listener),
			off: (event, listener): unknown => process.off(event, listener),
			listenerCount: (event): number => process.listenerCount(event),
			mode: readRejectionsMode(process.env.NODE_OPTIONS, process.execArgv),
			warn: (reason): void => {
				process.emitWarning(describeReason(reason), 'UnhandledPromiseRejectionWarning');
			},
			failExitCode: (): void => {
				process.exitCode = 1;
			},
		};
	}

	return processTarget;
};

// What Node throws for a rejection with a value that is not an Error (`ERR_UNHANDLED_REJECTION`); the value is its cause.
// Unlike Node's own crash, the stack points into this listener and `uncaughtException` gets the origin
// `uncaughtException`, not `unhandledRejection`.
const toThrown = (reason: unknown): Error => {
	if (reason instanceof Error) {
		return reason;
	}

	const error = new Error(
		'This error originated either by throwing inside of an async function without a catch block, or by rejecting '
		+ `a promise which was not handled with .catch(). The promise rejected with the reason "${inspect(reason)}".`,
		{ cause: reason },
	);

	error.name = 'UnhandledPromiseRejection';

	return Object.assign(error, { code: 'ERR_UNHANDLED_REJECTION' });
};

// What Node does with a rejection nobody else handled once a listener exists: `throw` and `warn-with-error-code` are
// done here; under `warn` Node prints its warning itself after the listeners, `strict` it has thrown before them,
// `none` is silent.
const treatAsNode = (target: RejectionTarget, reason: unknown): void => {
	if (target.listenerCount('unhandledRejection') > 1) {
		return;
	}

	if (target.mode === 'throw') {
		throw toThrown(reason);
	}

	if (target.mode === 'warn-with-error-code') {
		target.warn(reason);
		target.failExitCode();
	}
};

interface SharedListener {
	readonly listener: (reason: unknown) => void;
	sessions: number;
}

// one listener per target for every session: several would see one rejection several times and each other as foreign
const sharedListeners = new WeakMap<RejectionTarget, SharedListener>();

/**
 * A rejection nobody handled whose causes hold the stop reason of a context — work a task left without `await`, of
 * the core or of user code (`sleep` or `fetch` on `ctx.signal`) — becomes a warning of its run (`reportAbandonedWork`).
 * Any other one is treated as Node would without this listener. One listener per target, shared by the sessions;
 * returns a function that releases it.
 */
export const listenForAbandonedRejections = (target: RejectionTarget): (() => void) => {
	let shared = sharedListeners.get(target);

	if (!shared) {
		const listener = (reason: unknown): void => {
			if (!reportAbandonedWork(reason)) {
				treatAsNode(target, reason);
			}
		};

		shared = { listener, sessions: 0 };
		sharedListeners.set(target, shared);
		target.on('unhandledRejection', listener);
	}

	const own = shared;
	let released = false;

	own.sessions += 1;

	return () => {
		if (released) {
			return;
		}

		released = true;
		own.sessions -= 1;

		if (own.sessions === 0) {
			target.off('unhandledRejection', own.listener);
			sharedListeners.delete(target);
		}
	};
};
