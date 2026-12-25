import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { setImmediate } from 'node:timers/promises';

import { isLocalHost } from '../../config/index.ts';
import { bindContext, createRunContext, createRunResources, createRunServices, expireContext } from '../../context/index.ts';
import { PlanError } from '../../plan/index.ts';
import { createRunState, reduceRunState } from '../../run-model/index.ts';
import {
	completeRuntime,
	createEventBus,
	createInteractionQueue,
	createSecretMasker,
	systemClock,
} from '../../services/index.ts';
import { mapSequential } from '../../shared/index.ts';

import type { ConfigLoadInfo, ValidatedConfig } from '../../config/index.ts';
import type { RunMode, VarsRecord } from '../../context/index.ts';
import type { Plan, RunRequest } from '../../plan/index.ts';
import type { RunEvent, RunEventBus, RunResult, RunState } from '../../run-model/index.ts';
import type { Clock, Interaction, Runtime, SecretMasker, Transport } from '../../services/index.ts';
import type { CoreText } from '../../shared/index.ts';
import { connectHosts, executeHost, resolveConfigControlDirectory, skipHost, toControlPersist } from '../hosts/index.ts';
import { runPreflight } from '../phases/index.ts';
import { buildRunResult, createRunHandle, createStepTracker } from '../session/index.ts';
import type { ConnectedHost, Outcome, RunHandle, RunSession, RunSetup, TransportFactory } from '../session/index.ts';
import { resolveRunVars } from '../vars/index.ts';

export interface StartRunOptions {
	// the plan is data only: task code, hosts and checks come from the config it was built from
	readonly config: ValidatedConfig;
	readonly mode: RunMode;
	readonly interaction: Interaction;
	readonly signal?: AbortSignal;
	readonly clock?: Clock;
	readonly runId?: string;
	// transports of the run; what is not given comes from `createDefaultRuntime` (ssh and local processes)
	readonly runtime?: Partial<Runtime>;
	// for ssh control sockets; a shorter fallback is used when the socket path would be too long
	readonly controlDirectory?: string;
	// the directory of taskop.config.ts, for `localPath`; the current directory by default
	readonly rootDirectory?: string;
	// how the config was loaded: the `config.loaded` event after `run.created`, so the run log has it
	readonly configLoad?: ConfigLoadInfo;
	// what the run was started with, for `run.started` and `run.rejected`; the selection of the plan by default
	readonly request?: RunRequest;
}

interface HostsOutcome {
	readonly outcomes: ReadonlyMap<string, Outcome>;
	readonly preflightFailed: boolean;
}

// Everything ssh needs is computed here, from the config: the runtime gets data only.
const createRemoteTransportFactory = (runtime: Runtime, config: ValidatedConfig, controlDirectory: string): TransportFactory => {
	let resolvedDirectory: string | undefined;
	const { keepConnections } = config.defaults;

	return (connection, host) => {
		if (isLocalHost(host)) {
			return runtime.createTransport({ kind: 'local' });
		}

		if (resolvedDirectory === undefined) {
			resolvedDirectory = resolveConfigControlDirectory(config, controlDirectory);
		}

		const controlPersist = keepConnections === undefined ? undefined : toControlPersist(keepConnections);

		return runtime.createTransport({
			kind: 'remote',
			hostName: host.name,
			connection,
			controlDirectory: resolvedDirectory,
			keepConnections: controlPersist,
		});
	};
};

const linkSignal = (controller: AbortController, signal: AbortSignal | undefined): void => {
	if (signal?.aborted) {
		controller.abort(signal.reason);
	}

	signal?.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
};

// Without a signal: sockets must be closed even after Ctrl+C. A failed close is reported, not thrown.
// One turn of the loop first: Node tells unhandled rejections between turns, so work of the last task already rejected
// (`sleep` on `ctx.signal`) is still a warning of the run. Later rejections are handled quietly (`AbandonedWork.close`).
const closeTransports = async (setup: RunSetup, localTransport: Transport): Promise<void> => {
	await setImmediate();

	const results = await Promise.allSettled([...setup.transports, localTransport].map(async (transport) => transport.close()));

	results.forEach((result) => {
		if (result.status === 'rejected') {
			setup.bus.emit({
				type: 'log',
				level: 'warn',
				message: { code: 'core.log.close-failed', params: { detail: String(result.reason) } } satisfies CoreText,
			});
		}
	});
};

const createSession = (setup: RunSetup, vars: VarsRecord): RunSession => ({
	...setup,
	runContext: bindContext(createRunContext(setup.runData, vars), createRunServices(setup.run)),
});

// `true` — the tasks may start: every check passed, or the checks are skipped by `mode.skipPreflight`.
const runChecks = async (session: RunSession, connected: ReadonlyMap<string, ConnectedHost>): Promise<boolean> => {
	if (!session.mode.skipPreflight) {
		return runPreflight(session, connected);
	}

	if (session.plan.preflight.length > 0) {
		const checks = session.plan.preflight.map((planned) => planned.name);

		const message: CoreText = { code: 'core.log.preflight-skipped', params: { checks } };

		session.bus.emit({ type: 'log', level: 'warn', message });
	}

	return true;
};

const runHosts = async (session: RunSession): Promise<HostsOutcome> => {
	const connected = await connectHosts(session);
	const preflightFailed = !await runChecks(session, connected);

	if (session.mode.preflightOnly) {
		return { outcomes: new Map(), preflightFailed };
	}

	const outcomes = await mapSequential(session.plan.hosts, async (planned) => {
		const host = connected.get(planned.name);

		if (!host) {
			return skipHost(session, planned, 'host-failed');
		}

		return preflightFailed ? skipHost(session, planned, 'preflight-failed') : executeHost(session, planned, host);
	});

	return { outcomes: new Map(session.plan.hosts.map((planned, index) => [planned.name, outcomes[index]])), preflightFailed };
};

// Without the vars nothing can connect: hosts are not even tried, their tasks are skipped like after a failed preflight.
const runPhases = async (setup: RunSetup): Promise<HostsOutcome> => {
	const vars = await resolveRunVars(setup);

	if (!vars) {
		const hosts = setup.mode.preflightOnly ? [] : setup.plan.hosts;
		const skipped = hosts.map((planned) => [planned.name, skipHost(setup, planned, 'preflight-failed')] as const);

		return { outcomes: new Map(skipped), preflightFailed: true };
	}

	const session = createSession(setup, vars);

	try {
		return await runHosts(session);
	} finally {
		expireContext(session.runContext);
	}
};

const execute = async (setup: RunSetup, localTransport: Transport, getState: () => RunState): Promise<RunResult> => {
	const { bus, clock, plan, mode, configLoad, request } = setup;
	const startedAt = clock.monotonic();

	bus.emit({ type: 'run.created' });

	if (configLoad !== undefined) {
		bus.emit({ type: 'config.loaded', ...configLoad });
	}

	if (plan.errors.length > 0) {
		bus.emit({ type: 'run.rejected', request, errors: plan.errors, warnings: plan.warnings });
		await localTransport.close();

		throw new PlanError(plan.errors);
	}

	bus.emit({ type: 'run.started', request, plan, mode });

	const { outcomes, preflightFailed } = await runPhases(setup).finally(async () => closeTransports(setup, localTransport));
	const durationMs = clock.monotonic() - startedAt;
	// the errors of the outcomes were serialized before the bus masked them: the result goes to the caller masked too
	const result = setup.run.masker.maskDeep(
		buildRunResult(getState(), outcomes, { aborted: setup.signal.aborted, preflightFailed, durationMs }),
	);

	bus.emit({ type: 'run.finished', result, durationMs });

	return result;
};

// Closed whatever the end: a later report of abandoned work is quiet.
const executeClosing = async (setup: RunSetup, localTransport: Transport, getState: () => RunState): Promise<RunResult> => {
	try {
		return await execute(setup, localTransport, getState);
	} finally {
		setup.run.abandonedWork.close();
	}
};

// Starts the run and returns the handle at once; the work begins on the next tick, so listeners added
// right after the call receive every event, starting with `run.created`. A plan with errors doesn't throw:
// the run ends with `run.rejected`, and `getResult` rejects with `PlanError`.
// Subscribed first: the state is complete before any frontend sees an event.
const trackRunState = (bus: RunEventBus): (() => RunState) => {
	let state = createRunState();

	bus.subscribe((event) => {
		state = reduceRunState(state, event);
	});

	return () => state;
};

interface RunParts {
	readonly bus: RunEventBus;
	readonly clock: Clock;
	readonly masker: SecretMasker;
	readonly controller: AbortController;
	readonly runtime: Runtime;
	readonly localTransport: Transport;
}

const createRunSetup = (plan: Plan, options: StartRunOptions, parts: RunParts): RunSetup => {
	const { bus, clock, masker, controller, runtime, localTransport } = parts;
	let stopped = false;

	return {
		config: options.config,
		configLoad: options.configLoad,
		request: options.request ?? { kind: 'run', selection: plan.selection },
		plan,
		mode: options.mode,
		bus,
		clock,
		run: createRunResources({
			bus,
			clock,
			masker,
			interaction: createInteractionQueue({ interaction: options.interaction, bus }),
			localTransport,
			rootDirectory: path.resolve(options.rootDirectory ?? '.'),
		}),
		runData: { mode: options.mode, signal: controller.signal },
		signal: controller.signal,
		createTransport: createRemoteTransportFactory(runtime, options.config, options.controlDirectory ?? path.resolve('.taskop/cm')),
		steps: createStepTracker(bus),
		stop: (): void => {
			stopped = true;
		},
		isStopped: () => stopped,
		abort: () => controller.abort(),
		transports: [],
	};
};

export const startRun = (plan: Plan, options: StartRunOptions): RunHandle => {
	const controller = new AbortController();
	const clock = options.clock ?? systemClock;
	const runId = options.runId ?? randomUUID();
	const masker = createSecretMasker();
	const bus = createEventBus<RunEvent>({ runId, clock, masker });
	const getState = trackRunState(bus);

	linkSignal(controller, options.signal);

	const runtime = completeRuntime(options.runtime);
	const localTransport = runtime.createTransport({ kind: 'local' });
	const setup = createRunSetup(plan, options, { bus, clock, masker, controller, runtime, localTransport });
	const result = setImmediate().then(async () => executeClosing(setup, localTransport, getState));

	// a rejected run is told by `run.rejected` already; any other failure stays an unhandled rejection
	result.catch((error: unknown) => {
		if (!(error instanceof PlanError)) {
			throw error;
		}
	});

	return createRunHandle(runId, bus, result, () => controller.abort());
};
