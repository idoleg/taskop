import {
	bindContext,
	createDeferredActionContext,
	createHostResources,
	createHostServices,
	createHostVarsContext,
	createPreflightContext,
	createRunContext,
	createRunResources,
	createRunServices,
	createTaskContext,
	expireContext,
} from '../../context/index.ts';
import { createFakeClock } from '../../services/clock/clock.fake.ts';
import {
	createEventBus,
	createHostTransport,
	createInteractionQueue,
	createSecretMasker,
	isSameConnection,
	nonInteractive,
} from '../../services/index.ts';
import { createFakeTransport } from '../../services/transport/transport.fake.ts';

import type {
	AnyContext,
	ContextConnection,
	DeferredActionContext,
	DeferredRequest,
	HostResources,
	HostVarsContext,
	PreflightContext,
	RunContext,
	RunMode,
	TaskContext,
	VarsRecord,
} from '../../context/index.ts';
import type { RunEvent, RunEventBus } from '../../run-model/index.ts';
import type {
	Clock,
	Interaction,
	SshConnection,
	Transport,
} from '../../services/index.ts';

export const TestRunMode: RunMode = {
	check: false,
	diff: false,
	step: false,
	// parallel hosts: disabled until implemented
	// parallel: 1,
	failFast: false,
	forceDeferred: false,
	bootstrap: false,
	timeoutMs: undefined,
	vars: {},
	preflightOnly: false,
	skipPreflight: false,
};

export interface ContextByKind {
	run: RunContext;
	// what a function in the vars of a host gets: the run and the connection of the host
	hostVars: HostVarsContext;
	preflight: PreflightContext;
	task: TaskContext;
	deferred: DeferredActionContext;
}

export type TestContextKind = keyof ContextByKind;

export interface TestContextOptions<Kind extends TestContextKind> {
	// 'task' by default
	kind?: Kind;
	transport?: Transport;
	// a `--bootstrap` run: `transport` is of `bootstrapConnection`, this one of `ctx.host.connection`;
	// `connection(ctx).useRegular()` and a failed new connection over `transport` move the commands to it
	regularTransport?: Transport;
	// with `regularTransport`: what the config puts over `connection`, port 22 by default — so give `connection`
	// another port, or the two are one connection and there is nothing to switch to
	bootstrapConnection?: Partial<ContextConnection>;
	localTransport?: Transport;
	mode?: Partial<RunMode>;
	hostName?: string;
	// `ctx.host.connection`; `test-host:22` without sudo by default
	connection?: Partial<ContextConnection>;
	// `ctx.vars` as the context sees them: of the config, the host and `--var`, already resolved; a task with declared
	// vars is tested with `runTestTask`, which checks them against its schemas
	vars?: VarsRecord;
	// what `localPath` resolves against: the directory of taskop.config.ts in a run, the current one by default
	rootDirectory?: string;
	// task id for 'task', action name for 'deferred'
	name?: string;
	interaction?: Interaction;
	clock?: Clock;
	signal?: AbortSignal;
	// every event as it is emitted, already masked: to interleave the events with what the transport got
	onEvent?: (event: RunEvent) => void;
}

export interface TestContext<Context extends AnyContext> {
	readonly ctx: Context;
	// every event of the run, already masked
	readonly events: readonly RunEvent[];
	// the masker of the run: the events are masked by the bus, what the transport got is not
	mask: (text: string) => string;
	// what tasks requested with `defer` on the host
	deferredRequests: () => readonly DeferredRequest[];
	// another context of the same run and host, e.g. the next task
	createContext: <Kind extends TestContextKind>(kind: Kind, name?: string) => ContextByKind[Kind];
	// ends every context created so far, as the runner does after a task
	expire: () => void;
}

const DefaultNames: Record<TestContextKind, string> = {
	run: '',
	hostVars: '',
	preflight: '',
	task: 'test:task',
	deferred: 'test-action',
};

interface TestHost {
	readonly name: string;
	readonly connection: ContextConnection;
	readonly bootstrapConnection?: ContextConnection;
}

const toSshConnection = ({ host, port, user, become }: ContextConnection): SshConnection => ({ host, port, user, become });

// Like `connectHosts`: a fallback is an event of the host, outside of any task.
const createTestHostResources = (
	bus: RunEventBus,
	transport: Transport,
	regularTransport: Transport | undefined,
	{ name, connection, bootstrapConnection }: TestHost,
): HostResources => {
	if (!regularTransport || !bootstrapConnection) {
		return createHostResources(transport);
	}

	const bootstrap = toSshConnection(bootstrapConnection);
	const regular = toSshConnection(connection);
	const hostTransport = createHostTransport({
		connection: bootstrap,
		regular,
		createTransport: (target) => (target === bootstrap ? transport : regularTransport),
		onFallback: (from, to) => bus.emit({ type: 'host.reconnected', hostName: name, from, to, reason: 'fallback' }),
	});

	return createHostResources(hostTransport.transport, hostTransport.connections);
};

// A context bound to real services over a fake transport: operations and primitives are tested by calling them.
export const createTestContext = <Kind extends TestContextKind = 'task'>(
	options: TestContextOptions<Kind> = {},
): TestContext<ContextByKind[Kind]> => {
	const clock = options.clock ?? createFakeClock();
	const masker = createSecretMasker();
	const bus = createEventBus<RunEvent>({ runId: 'test-run', clock, masker });
	const events: RunEvent[] = [];
	const contexts: AnyContext[] = [];

	bus.subscribe((event) => {
		events.push(event);
		options.onEvent?.(event);
	});

	const run = createRunResources({
		bus,
		clock,
		masker,
		interaction: createInteractionQueue({ interaction: options.interaction ?? nonInteractive(), bus }),
		localTransport: options.localTransport ?? createFakeTransport(),
		rootDirectory: options.rootDirectory ?? process.cwd(),
	});
	// what the runner merges from the config, the host and `--var`: tests give the result
	const connection: ContextConnection = { host: 'test-host', port: 22, become: false, ...options.connection };
	const bootstrapConnection: ContextConnection = { ...connection, port: 22, ...options.bootstrapConnection };
	const hasBootstrap = options.regularTransport !== undefined
		&& !isSameConnection(toSshConnection(bootstrapConnection), toSshConnection(connection));
	const host = {
		name: options.hostName ?? 'test-host',
		connection,
		bootstrapConnection: hasBootstrap ? bootstrapConnection : undefined,
		vars: Object.freeze({ ...options.vars }),
	};
	const hostResources = createTestHostResources(bus, options.transport ?? createFakeTransport(), options.regularTransport, host);
	const runData = {
		mode: { ...TestRunMode, bootstrap: options.regularTransport === undefined ? TestRunMode.bootstrap : true, ...options.mode },
		signal: options.signal ?? new AbortController().signal,
	};

	const track = <Context extends AnyContext>(ctx: Context): Context => {
		contexts.push(ctx);

		return ctx;
	};

	const createByKind = (kind: TestContextKind, name: string = DefaultNames[kind]): AnyContext => {
		switch (kind) {
			case 'run':
				return track(bindContext(createRunContext(runData, host.vars), createRunServices(run)));
			case 'hostVars':
				return track(bindContext(createHostVarsContext(runData, host.vars, host), createRunServices(run)));
			case 'preflight':
				return track(bindContext(
					createPreflightContext(runData, host),
					createHostServices(run, hostResources, { hostName: host.name }),
				));
			case 'task':
				return track(bindContext(
					createTaskContext(runData, host, name),
					createHostServices(run, hostResources, { hostName: host.name, taskId: name }),
				));
			case 'deferred':
				return track(bindContext(
					createDeferredActionContext(runData, host, name),
					createHostServices(run, hostResources, { hostName: host.name, actionName: name }),
				));
		}
	};

	const createContext = <ContextKind extends TestContextKind>(kind: ContextKind, name?: string): ContextByKind[ContextKind] => (
		createByKind(kind, name) as ContextByKind[ContextKind]
	);

	return {
		ctx: createContext(options.kind ?? 'task' as Kind, options.name),
		events,
		mask: masker.mask,
		deferredRequests: hostResources.deferred.requests,
		createContext,
		expire: () => contexts.forEach(expireContext),
	};
};
