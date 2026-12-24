import { isUtf8 } from 'node:buffer';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';

import { isCodedText, isTaskopError } from 'taskop-shell/errors';
import type { TaskopText } from 'taskop-shell/errors';

import { toDumpValue } from '../../primitives/log/dump-value.ts';
import { createFakeTransport } from '../../services/transport/transport.fake.ts';
import { errorMessage } from '../../shared/index.ts';

import type { StepStatus } from '../../execution/index.ts';
import type { CommandStopReason, ConnectionEndpoint, RunEvent } from '../../run-model/index.ts';
import type { CommandResult, SyncResult, Transport } from '../../services/index.ts';
import type { RecordedRequest } from '../../services/interaction/interaction.fake.ts';

import { createTestContext } from './context.fake.ts';
import type { ContextByKind, TestContextKind, TestContextOptions } from './context.fake.ts';

export interface StepsSnapshot {
	// readable text for `toMatchFileSnapshot`: steps, commands, their stdin, results — with secrets masked
	readonly text: string;
	// `<step> = <status>` of every step that isn't `ok`: a configured host should have none
	readonly changedSteps: readonly string[];
}

type TransportName = 'local' | 'remote';

type TimelineEntry
	= { readonly kind: 'event'; readonly event: RunEvent }
		| { readonly kind: 'exec'; readonly transport: TransportName; readonly input: Buffer | string | undefined }
		| { readonly kind: 'sync'; readonly localDirectory: string; readonly remoteDirectory: string };

// The core has no texts of its own: a coded text and a coded error show as their code and params.
const snapshotText = (text: TaskopText): string => (isCodedText(text) ? `${text.code} ${JSON.stringify(text.params ?? {})}` : text);

const snapshotError = (error: unknown): string => (
	isTaskopError(error) ? snapshotText({ code: error.code, params: error.details }) : errorMessage(error)
);

// What changes from run to run or from machine to machine, and nothing else.
const Normalizations: readonly (readonly [RegExp, string])[] = [
	[/\.taskop-[0-9a-f]{8}\b/g, '.taskop-XXXX'],
	[/\.[0-9a-f]{8}\.part\b/g, '.XXXX.part'],
	// backups and manifests take the real time, not the clock of the run
	[/\.\d{8}-\d{6}\.bak\b/g, '.<time>.bak'],
	[/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\b/g, '<time>'],
];

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A directory of `mkdtemp` has a random name: `<tmp>` in its place, whichever spelling of the temporary directory it took.
const TemporaryDirectory = new RegExp(
	`(?:${[...new Set([tmpdir(), realpathSync(tmpdir())])].map(escapeRegExp).join('|')})/[^/\\s'"]+`,
	'g',
);

//// Recording

// Records what the code gave the transport, in the order it did, between the events.
const journaled = (transport: Transport, name: TransportName, timeline: TimelineEntry[]): Transport => ({
	...transport,
	exec: async (command, options = {}): Promise<CommandResult> => {
		if (!options.signal?.aborted) {
			timeline.push({ kind: 'exec', transport: name, input: options.input });
		}

		return transport.exec(command, options);
	},
	sync: async (localDirectory, remoteDirectory, options = {}): Promise<SyncResult> => {
		timeline.push({ kind: 'sync', localDirectory, remoteDirectory });

		return transport.sync(localDirectory, remoteDirectory, options);
	},
});

//// Tree

interface StepNode {
	readonly kind: 'step';
	readonly name: string;
	readonly ignoreErrors: boolean;
	readonly children: SnapshotNode[];
	status?: StepStatus;
	ignored?: boolean;
}

interface CommandNode {
	readonly kind: 'command';
	readonly command: string;
	readonly name?: string;
	readonly tags: readonly string[];
	transport?: TransportName;
	input?: Buffer | string;
	sync?: string;
	finished?: { readonly exitCode: number | null; readonly reason?: CommandStopReason };
}

interface NoteNode {
	readonly kind: 'note';
	readonly text: string;
}

type SnapshotNode = CommandNode | NoteNode | StepNode;

const commandTags = (event: Extract<RunEvent, { type: 'command.started' }>): string[] => [
	event.readOnly ? 'read' : undefined,
	event.condition ? 'condition' : undefined,
	event.unescaped ? 'unescaped' : undefined,
	event.transmittedViaStdin ? 'via stdin' : undefined,
].filter((tag) => tag !== undefined);

const formatAnswer = (recorded: RecordedRequest | undefined): string => {
	if (recorded?.answer === undefined) {
		return '';
	}

	return ` → ${recorded.kind === 'password' ? '***' : JSON.stringify(recorded.answer)}`;
};

const formatEndpoint = ({ host, port = 22 }: ConnectionEndpoint): string => `${host}:${port}`;

// Steps nest by `parentStepId`; a command goes into its step, a note into the innermost step still running.
const buildTree = (timeline: readonly TimelineEntry[], answers: readonly RecordedRequest[]): SnapshotNode[] => {
	const root: SnapshotNode[] = [];
	const steps = new Map<number, StepNode>();
	const running: StepNode[] = [];
	const commands = new Map<number, CommandNode>();
	let lastCommand: CommandNode | undefined;
	let interactions = 0;

	const childrenOf = (stepId: number | undefined): SnapshotNode[] => (
		stepId === undefined ? root : (steps.get(stepId)?.children ?? root)
	);
	const addNote = (text: string): void => {
		(running.at(-1)?.children ?? root).push({ kind: 'note', text });
	};

	const addEvent = (event: RunEvent): void => {
		switch (event.type) {
			case 'step.started': {
				const step: StepNode = { kind: 'step', name: event.name, ignoreErrors: event.ignoreErrors ?? false, children: [] };

				childrenOf(event.parentStepId).push(step);
				steps.set(event.stepId, step);
				running.push(step);

				return;
			}
			case 'step.finished': {
				const step = steps.get(event.stepId);

				if (step) {
					step.status = event.status;
					step.ignored = event.ignored ?? false;
					running.splice(running.indexOf(step), 1);
				}

				return;
			}
			case 'command.started': {
				const command: CommandNode = {
					kind: 'command',
					command: event.command,
					...(event.name === undefined ? {} : { name: event.name }),
					tags: commandTags(event),
				};

				childrenOf(event.stepId).push(command);
				commands.set(event.commandId, command);
				lastCommand = command;

				return;
			}
			case 'command.finished': {
				const command = commands.get(event.commandId);

				if (command) {
					command.finished = { exitCode: event.exitCode, ...(event.reason ? { reason: event.reason } : {}) };
				}

				return;
			}
			case 'log':
				if (event.level === 'warn') {
					addNote(`! ${snapshotText(event.message)}`);
				}

				return;
			// always `info`: nothing to note
			case 'log.values':
				return;
			case 'log.table':
			case 'log.dump':
				if (event.level === 'warn') {
					addNote(`! ${snapshotText(event.title ?? event.type)}`);
				}

				return;
			case 'interaction.requested':
				addNote(`? ${event.kind}: ${snapshotText(event.message)}${formatAnswer(answers[interactions])}`);
				interactions += 1;

				return;
			case 'host.rebooting':
				addNote(`↻ reboot${event.reasons.length > 0 ? `: ${event.reasons.map(snapshotText).join(', ')}` : ''}`);

				return;
			case 'host.rebooted':
				addNote('↻ the host is back');

				return;
			case 'host.reconnected':
				addNote(`⇄ connection (${event.reason}): ${formatEndpoint(event.from)} → ${formatEndpoint(event.to)}`);

				return;
			default:
		}
	};

	timeline.forEach((entry) => {
		if (entry.kind === 'event') {
			addEvent(entry.event);

			return;
		}

		if (!lastCommand) {
			return;
		}

		if (entry.kind === 'sync') {
			lastCommand.sync = `⇄ ${entry.localDirectory} → ${entry.remoteDirectory}`;

			return;
		}

		lastCommand.transport = entry.transport;
		lastCommand.input = entry.input;
	});

	return root;
};

//// Text

const indent = (depth: number): string => '  '.repeat(depth);

// The continuation lines of a multi-line text under its first line.
const continueLines = (text: string, depth: number): string => text.split('\n').join(`\n${indent(depth)}  `);

// Byte for byte: a missing trailing newline is a line of its own, as in `diff`.
const inputLines = (input: Buffer | string, mask: (text: string) => string): string[] => {
	const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8');

	if (buffer.includes(0) || !isUtf8(buffer)) {
		return [`| <binary, ${buffer.length} bytes, sha256 ${createHash('sha256').update(buffer).digest('hex')}>`];
	}

	const text = mask(buffer.toString('utf8'));

	if (text === '') {
		return ['| <empty>'];
	}

	const lines = (text.endsWith('\n') ? text.slice(0, -1) : text)
		.split('\n')
		.map((line) => (line === '' ? '|' : `| ${line}`));

	return text.endsWith('\n') ? lines : [...lines, '\\ No newline at end of file'];
};

const formatStatus = (step: StepNode): string => `${step.status ?? 'unfinished'}${step.ignored ? ' (error ignored)' : ''}`;

const formatExit = (command: CommandNode): string => {
	if (!command.finished) {
		return 'unfinished';
	}

	const { exitCode, reason } = command.finished;

	return exitCode === 0 ? '' : `exit ${exitCode ?? '-'}${reason ? ` (${reason})` : ''}`;
};

// `step` — the step that holds only this command and is named by it: one entry with the status of the step.
const commandLines = (command: CommandNode, depth: number, mask: (text: string) => string, step?: StepNode): string[] => {
	const name = command.name === undefined ? '' : `${command.name}: `;
	const tags = [...command.tags, ...(command.transport === 'local' ? ['local'] : [])];
	const exit = formatExit(command);
	const outcome = step ? [exit, formatStatus(step)].filter((part) => part !== '').join(', ') : exit || 'ok';
	// a template literal script starts with a newline: it says nothing
	const script = continueLines(command.command.replace(/^\n+/, ''), depth);

	return [
		`${indent(depth)}$ ${name}${script}${tags.length > 0 ? `  [${tags.join(', ')}]` : ''}`,
		...(command.input === undefined ? [] : inputLines(command.input, mask).map((line) => `${indent(depth + 1)}${line}`)),
		...(command.sync === undefined ? [] : [`${indent(depth + 1)}${command.sync}`]),
		`${indent(depth + 1)}→ ${outcome}`,
	];
};

const nodeLines = (node: SnapshotNode, depth: number, mask: (text: string) => string): string[] => {
	if (node.kind === 'note') {
		return [`${indent(depth)}${continueLines(node.text, depth)}`];
	}

	if (node.kind === 'command') {
		return commandLines(node, depth, mask);
	}

	const [only] = node.children;

	// `remote` is a step of its own named by its command: the step adds nothing but the status
	if (node.children.length === 1 && only.kind === 'command' && (only.command === node.name || only.name === node.name)) {
		return commandLines(only, depth, mask, node);
	}

	// `ensure` named by the command it applies: one entry with the status of the outer step
	if (node.children.length === 1 && only.kind === 'step' && only.name === node.name) {
		return nodeLines({ ...only, status: node.status, ignored: node.ignored }, depth, mask);
	}

	return [
		`${indent(depth)}▸ ${continueLines(node.name, depth)}${node.ignoreErrors ? '  [ignoreErrors]' : ''}`,
		...node.children.flatMap((child) => nodeLines(child, depth + 1, mask)),
		`${indent(depth + 1)}= ${formatStatus(node)}`,
	];
};

const notOkSteps = (nodes: readonly SnapshotNode[]): string[] => nodes.flatMap((node) => {
	if (node.kind !== 'step') {
		return [];
	}

	return [
		...notOkSteps(node.children),
		...(node.status === 'ok' ? [] : [`${node.name} = ${formatStatus(node)}`]),
	];
});

const totalStatus = (nodes: readonly SnapshotNode[]): string => {
	const statuses = nodes.flatMap((node) => (node.kind === 'step' && node.status ? [node.status] : []));

	return (['failed', 'changed', 'would-change', 'skipped'] as const).find((status) => statuses.includes(status)) ?? 'ok';
};

const formatJson = (value: unknown, mask: (text: string) => string): string => (
	mask(JSON.stringify(toDumpValue(value, mask), null, 2))
);

const formatHeader = (options: TestContextOptions<TestContextKind>): string => {
	const connection = { host: 'test-host', port: 22, become: false, ...options.connection };
	const user = connection.user === undefined ? '' : `${connection.user}@`;
	const flags = Object.entries(options.mode ?? {})
		.filter(([, value]) => value === true)
		.map(([flag]) => ` --${flag}`)
		.join('');

	const become = connection.become ? 'yes' : 'no';

	return `# ${options.hostName ?? 'test-host'}: ${user}${connection.host}:${connection.port}, become: ${become}${flags}`;
};

////

/**
 * Runs `run` on a test context and writes down what it would do to the host: steps with their statuses, commands with
 * their stdin, rsync, questions, warnings, deferred actions and the result. A failure is a part of the snapshot, not
 * a rejected promise. Secrets are masked; temporary names, backup times and `rootDirectory` are normalized.
 */
export const snapshotSteps = async <Kind extends TestContextKind = 'task'>(
	run: (ctx: ContextByKind[Kind]) => Promise<unknown>,
	options: TestContextOptions<Kind> = {},
): Promise<StepsSnapshot> => {
	const timeline: TimelineEntry[] = [];
	const rootDirectory = options.rootDirectory ?? process.cwd();
	const test = createTestContext<Kind>({
		...options,
		rootDirectory,
		transport: journaled(options.transport ?? createFakeTransport(), 'remote', timeline),
		localTransport: journaled(options.localTransport ?? createFakeTransport(), 'local', timeline),
		...(options.regularTransport ? { regularTransport: journaled(options.regularTransport, 'remote', timeline) } : {}),
		onEvent: (event) => {
			timeline.push({ kind: 'event', event });
			options.onEvent?.(event);
		},
	});
	let outcome: { readonly failed: false; readonly value: unknown } | { readonly failed: true; readonly error: unknown };

	try {
		outcome = { failed: false, value: await run(test.ctx) };
	} catch (error) {
		outcome = { failed: true, error };
	} finally {
		test.expire();
	}

	const answers = options.interaction !== undefined && 'requests' in options.interaction
		? options.interaction.requests as readonly RecordedRequest[]
		: [];
	const tree = buildTree(timeline, answers);
	const deferred = test.deferredRequests().map(({ action, payloads }) => (
		`deferred: ${action.name}${payloads.length > 0 ? ` ${formatJson(payloads, test.mask)}` : ''}`
	));
	const result = !outcome.failed && outcome.value !== undefined ? [`result: ${formatJson(outcome.value, test.mask)}`] : [];
	const total = outcome.failed ? `total: failed: ${test.mask(snapshotError(outcome.error))}` : `total: ${totalStatus(tree)}`;
	const normalize = (text: string): string => Normalizations.reduce(
		(normalized, [pattern, replacement]) => normalized.replace(pattern, replacement),
		// a root of `/` or an empty one would replace every slash or character
		(rootDirectory.length > 1 ? text.split(rootDirectory).join('<root>') : text).replace(TemporaryDirectory, '<tmp>'),
	);

	return {
		text: normalize([
			formatHeader(options),
			'',
			...tree.flatMap((node) => nodeLines(node, 0, test.mask)),
			'',
			...deferred,
			...result,
			total,
			'',
		].join('\n')),
		changedSteps: notOkSteps(tree).map(normalize),
	};
};
