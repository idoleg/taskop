import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { Transform } from 'node:stream';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { StringDecoder } from 'node:string_decoder';

import { $ } from 'zx';
import type { Options } from 'zx';

import type { CommandResult, ExecOptions } from '../transport.types.ts';

import { createLineSplitter } from './line-splitter.ts';

export type ProcessEnvironment = Record<string, string | undefined>;

export interface ProcessOptions extends ExecOptions {
	// the environment of the process itself; the one of `taskop` by default
	readonly env?: ProcessEnvironment;
	// binary stdout is piped here instead of being decoded or retained in memory
	readonly stdoutFile?: string;
	readonly onStdoutChunk?: (chunk: Buffer) => void;
}

export type ProcessRunner = (command: string, args: readonly string[], options?: ProcessOptions) => Promise<CommandResult>;

// A decoder per stream: a multi-byte character may be split between chunks.
const forwardLines = (stream: Readable, onLine: (line: string) => void): (() => void) => {
	const decoder = new StringDecoder('utf8');
	const splitter = createLineSplitter(onLine);

	stream.on('data', (chunk: Buffer) => splitter.write(decoder.write(chunk)));

	return () => {
		splitter.write(decoder.end());
		splitter.flush();
	};
};

const combineSignals = (signals: readonly (AbortSignal | undefined)[]): AbortSignal | undefined => {
	const defined = signals.filter((signal) => signal !== undefined);

	return defined.length > 0 ? AbortSignal.any(defined) : undefined;
};

// The caller's signal wins over the own timeout: Ctrl+C during a slow command is not a timeout.
const stopReasonOf = (signal: AbortSignal | undefined, timeoutSignal: AbortSignal | undefined): CommandResult['stopReason'] => {
	if (signal?.aborted) {
		return 'aborted';
	}

	if (timeoutSignal?.aborted) {
		return 'timeout';
	}

	return undefined;
};

const ignoreBrokenPipe = (error: Error & { readonly code?: string }): void => {
	if (error.code !== 'EPIPE') {
		throw error;
	}
};

// a long transfer may print a lot to stderr; the result needs only its end for `CommandFailedError`
const StderrTailBytes = 64 * 1024;

const spawnToFile = async (
	command: string,
	args: readonly string[],
	stdoutFile: string,
	options: ProcessOptions,
): Promise<CommandResult> => {
	if (options.signal?.aborted) {
		return { exitCode: null, stdout: '', stderr: '', stopReason: 'aborted' };
	}

	// `0` means no timeout, as in `runProcess`
	const timeoutSignal = options.timeoutMs !== undefined && options.timeoutMs > 0 ? AbortSignal.timeout(options.timeoutMs) : undefined;
	const signal = combineSignals([options.signal, timeoutSignal]);
	// like zx: `env` replaces the environment, so the keys `withoutLocale` removed stay removed
	const child = spawn(command, [...args], {
		env: options.env ?? process.env,
		signal,
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	let stderrTail = Buffer.alloc(0);
	const flushStderr = forwardLines(child.stderr, (line) => options.onLine?.('stderr', line));

	child.stderr.on('data', (chunk: Buffer) => {
		stderrTail = Buffer.concat([stderrTail, chunk]).subarray(-StderrTailBytes);
	});

	const output = pipeline(
		child.stdout,
		new Transform({
			transform(chunk: Buffer, _encoding, callback): void {
				options.onStdoutChunk?.(chunk);
				callback(null, chunk);
			},
		}),
		createWriteStream(stdoutFile, { mode: 0o600 }),
	).catch((error: unknown) => {
		child.kill();
		throw error;
	});
	const exitCode = new Promise<number | null>((resolve, reject) => {
		child.once('error', (error: Error) => {
			if (!signal?.aborted) {
				reject(error);
			}
		});
		child.once('close', resolve);
	});

	const [code] = await Promise.all([exitCode, output]);

	flushStderr();

	// a process that exited by itself wasn't stopped, even if the signal fired meanwhile
	const stopReason = code === null ? stopReasonOf(options.signal, timeoutSignal) : undefined;

	return {
		exitCode: code,
		stdout: '',
		stderr: stderrTail.toString('utf8'),
		stopReason,
	};
};

// The only place where zx is used: everything else talks to processes through `Transport`.
export const runProcess: ProcessRunner = async (command, args, options = {}) => {
	if (options.stdoutFile !== undefined) {
		return spawnToFile(command, args, options.stdoutFile, options);
	}

	if (options.signal?.aborted) {
		return { exitCode: null, stdout: '', stderr: '', stopReason: 'aborted' };
	}

	// `0` means no timeout, like no value: `--timeout 0` turns it off instead of stopping every command at once
	const timeoutSignal = options.timeoutMs !== undefined && options.timeoutMs > 0 ? AbortSignal.timeout(options.timeoutMs) : undefined;
	// zx merges these over its defaults with `Object.assign`: a key set to `undefined` would erase a default, so an
	// absent option stays absent
	const zxOptions: Partial<Options> = {
		signal: combineSignals([options.signal, timeoutSignal]),
		nothrow: true,
		quiet: true,
		verbose: false,
	};

	// without input stdin is /dev/null: an empty write into a pipe of a process that already exited is an EPIPE
	if (options.input !== undefined && options.input !== '') {
		zxOptions.input = options.input;
	} else {
		zxOptions.stdio = ['ignore', 'pipe', 'pipe'];
	}

	if (options.env !== undefined) {
		zxOptions.env = options.env;
	}

	const child = $(zxOptions)`${command} ${args}`;

	// A process may exit without reading its input; zx doesn't listen for that, so the EPIPE would be uncaught.
	// The exit code of the process tells what happened.
	child.stdin?.on('error', ignoreBrokenPipe);

	const flushStdout = forwardLines(child.stdout, (line) => options.onLine?.('stdout', line));
	const flushStderr = forwardLines(child.stderr, (line) => options.onLine?.('stderr', line));
	const output = await child;

	flushStdout();
	flushStderr();

	const stopReason = stopReasonOf(options.signal, timeoutSignal);

	return {
		exitCode: output.exitCode,
		stdout: output.stdout,
		stderr: output.stderr,
		stopReason: output.exitCode === null ? stopReason : undefined,
	};
};
