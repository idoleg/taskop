import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { CommandStopReason } from '../events/index.ts';

import { createLineSplitter } from './process/index.ts';
import type { ProcessRunner } from './process/index.ts';
import type { RemoteCommand } from './remote-command.ts';
import type { RemoteTransportRequest, Runtime } from './runtime.ts';
import type {
	CommandResult,
	KeptConnections,
	SyncOptions,
	Transport,
	TransportDownloadOptions,
	TransportDownloadResult,
} from './transport.types.ts';

export interface FakeResponse {
	readonly exitCode?: number | null;
	readonly stdout?: string;
	readonly stdoutBuffer?: Buffer;
	readonly stderr?: string;
	readonly stopReason?: CommandStopReason;
}

// A string matches when the text of the command contains it.
export type FakeMatcher = RegExp | string | ((text: string) => boolean);

export type FakeCall
	= { readonly kind: 'disconnect' }
		| {
			readonly kind: 'exec';
			// as in `RemoteCommand`: `text` for people, what the rules match; `script` what a real transport would run
			readonly text: string;
			readonly script: string;
			readonly input?: string;
			readonly multiplex?: false;
			// the real transports send the script to `bash -s` through stdin
			readonly viaStdin?: true;
		}
		| { readonly kind: 'download'; readonly text: string; readonly script: string; readonly localPath: string }
		| { readonly kind: 'sync'; readonly localDirectory: string; readonly remoteDirectory: string; readonly options: SyncOptions };

export interface FakeTransport extends Transport {
	// the first matching rule answers; commands without a rule succeed with empty output
	on: (matcher: FakeMatcher, response: FakeResponse | ((text: string) => FakeResponse)) => FakeTransport;
	setSyncChanges: (changes: readonly string[]) => FakeTransport;
	// `keptConnections`: none by default, as without `keepConnections`
	setKeptConnections: (kept: KeptConnections) => FakeTransport;
	readonly calls: readonly FakeCall[];
	// the `text` of every `exec` call in order
	texts: () => string[];
	isClosed: () => boolean;
}

interface FakeRule {
	readonly matches: (text: string) => boolean;
	readonly respond: (text: string) => FakeResponse;
}

const toPredicate = (matcher: FakeMatcher): ((text: string) => boolean) => {
	if (typeof matcher === 'string') {
		return (text) => text.includes(matcher);
	}

	if (matcher instanceof RegExp) {
		return (text) => matcher.test(text);
	}

	return matcher;
};

const toText = (value: Buffer | string | undefined): string | undefined => (Buffer.isBuffer(value) ? value.toString('utf8') : value);

export const createFakeTransport = (): FakeTransport => {
	const rules: FakeRule[] = [];
	const calls: FakeCall[] = [];
	let syncChanges: readonly string[] = [];
	let keptConnections: KeptConnections = { host: false, jumpHosts: [] };
	let closed = false;

	const exec: Transport['exec'] = async (command, options = {}) => {
		// like `runProcess`: with an aborted signal nothing is started, so it is not a call either —
		// cleanup that passes the signal of the run would otherwise look like it ran
		if (options.signal?.aborted) {
			return Promise.resolve({ exitCode: null, stdout: '', stderr: '', stopReason: 'aborted' });
		}

		const multiplex = options.multiplex === false ? false : undefined;
		const viaStdin = command.viaStdin === true ? true : undefined;

		calls.push({
			kind: 'exec',
			text: command.text,
			script: command.script,
			input: toText(options.input),
			multiplex,
			viaStdin,
		});

		const response = rules.find((rule) => rule.matches(command.text))?.respond(command.text) ?? {};
		const result: CommandResult = {
			exitCode: response.exitCode === undefined ? 0 : response.exitCode,
			stdout: response.stdout ?? '',
			stderr: response.stderr ?? '',
			...(response.stopReason ? { stopReason: response.stopReason } : {}),
		};

		(['stdout', 'stderr'] as const).forEach((stream) => {
			const splitter = createLineSplitter((line) => options.onLine?.(stream, line));

			splitter.write(result[stream]);
			splitter.flush();
		});

		return Promise.resolve(result);
	};
	const download: Transport['download'] = async (
		command: RemoteCommand,
		localPath: string,
		options: TransportDownloadOptions = {},
	): Promise<TransportDownloadResult> => {
		if (options.signal?.aborted) {
			return {
				bytes: 0,
				sha256: createHash('sha256').digest('hex'),
				exitCode: null,
				stderr: '',
				stopReason: 'aborted',
			};
		}

		calls.push({ kind: 'download', text: command.text, script: command.script, localPath });

		const response = rules.find((rule) => rule.matches(command.text))?.respond(command.text) ?? {};
		const content = response.stdoutBuffer ?? Buffer.from(response.stdout ?? '');
		const stderr = response.stderr ?? '';

		await mkdir(path.dirname(localPath), { recursive: true });
		await writeFile(localPath, content, { mode: 0o600 });

		const splitter = createLineSplitter((line) => options.onLine?.('stderr', line));

		splitter.write(stderr);
		splitter.flush();

		return {
			bytes: content.length,
			sha256: createHash('sha256').update(content).digest('hex'),
			exitCode: response.exitCode === undefined ? 0 : response.exitCode,
			stderr,
			...(response.stopReason ? { stopReason: response.stopReason } : {}),
		};
	};

	const fake: FakeTransport = {
		exec,
		download,
		sync: async (localDirectory, remoteDirectory, options = {}) => {
			calls.push({ kind: 'sync', localDirectory, remoteDirectory, options });

			return Promise.resolve({ changes: syncChanges });
		},
		keptConnections: async () => Promise.resolve(keptConnections),
		disconnect: async () => {
			calls.push({ kind: 'disconnect' });

			return Promise.resolve();
		},
		close: async () => {
			closed = true;

			return Promise.resolve();
		},
		on: (matcher, response) => {
			rules.push({
				matches: toPredicate(matcher),
				respond: typeof response === 'function' ? response : (): FakeResponse => response,
			});

			return fake;
		},
		setSyncChanges: (changes) => {
			syncChanges = changes;

			return fake;
		},
		setKeptConnections: (kept) => {
			keptConnections = kept;

			return fake;
		},
		calls,
		texts: () => calls.flatMap((call) => (call.kind === 'exec' ? [call.text] : [])),
		isClosed: () => closed,
	};

	return fake;
};

export interface FakeRuntimeOptions {
	// the transport of a host; a new fake transport by default
	readonly remote?: (request: RemoteTransportRequest) => Transport;
	// the same transport for every run: a run closes it at the end, which a fake doesn't mind
	readonly local?: Transport;
	// `ssh -O check` and `ssh -O exit`: nothing is open by default
	readonly runProcess?: ProcessRunner;
}

// A runtime without ssh and without local processes.
export const createFakeRuntime = ({ remote, local, runProcess }: FakeRuntimeOptions = {}): Runtime => ({
	createTransport: (request): Transport => {
		if (request.kind === 'local') {
			return local ?? createFakeTransport();
		}

		return remote?.(request) ?? createFakeTransport();
	},
	runProcess: runProcess ?? (async (): Promise<CommandResult> => Promise.resolve({ exitCode: 0, stdout: '', stderr: '' })),
});
