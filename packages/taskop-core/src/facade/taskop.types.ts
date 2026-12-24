import type { ConfigDefaults, ConfigLoadInfo, ConfigSource, FileConfigSource, LoadConfigOptions } from '../config/index.ts';
import type { RunMode } from '../context/index.ts';
import type { ExecCommand, HostsQuery, Plan, Selection } from '../plan/index.ts';
import type { HostFacts } from '../primitives/index.ts';
import type { RunEvent } from '../run-model/index.ts';
import type {
	CloseConnectionsResult,
	CollectedFromHosts,
	CollectedHost,
	InspectedHostVars,
	InspectedVars,
	RunHandle,
} from '../runner/index.ts';
import type { ClockSpec, Interaction, Runtime } from '../services/index.ts';

/** Node's `--unhandled-rejections` modes; `throw` is the default. */
export type UnhandledRejectionsMode = 'throw' | 'strict' | 'warn' | 'warn-with-error-code' | 'none';

/**
 * Where unhandled rejections are heard: `process` by default (`processRejections`), tests give their own. A rejection
 * that is not abandoned work is treated as Node would without the facade's listener, by `mode`.
 */
export interface RejectionTarget {
	on: (event: 'unhandledRejection', listener: (reason: unknown) => void) => unknown;
	off: (event: 'unhandledRejection', listener: (reason: unknown) => void) => unknown;
	listenerCount: (event: 'unhandledRejection') => number;
	readonly mode: UnhandledRejectionsMode;
	// `warn` and `warn-with-error-code`: the warning Node would print
	warn: (reason: unknown) => void;
	// `warn-with-error-code`: exit code 1 once the process ends
	failExitCode: () => void;
}

// The events of a session. Only the events of its runs so far; events of the session itself (a reloaded config,
// a failed worker) join the union with `isolation: 'worker'`, so a listener has to tell them by `type` from the start.
export type TaskopEvent = RunEvent;

export type TaskopEventListener = (event: TaskopEvent) => void;

// `none` — the config is loaded in the thread of the caller; `worker` — in a worker thread, reloaded by a new worker
export type TaskopIsolation = 'none' | 'worker';

interface BaseTaskopOptions {
	// transports and local processes, always in the thread of the caller; what is not given comes from `createDefaultRuntime`
	readonly runtime?: Partial<Runtime>;
	// `system` by default
	readonly clock?: ClockSpec;
}

// A config in memory exists only in the thread that holds it: a worker loads a file.
export interface LocalTaskopOptions extends BaseTaskopOptions {
	readonly isolation?: 'none';
	readonly source: ConfigSource;
	// functions, so not for a worker: tests replace the loaders of files and the clock of the load time
	readonly loadOptions?: LoadConfigOptions;
	/** Heard for unhandled rejections of work abandoned by tasks, from the first run to `close`: `process` by default. */
	readonly rejections?: RejectionTarget;
}

export interface WorkerTaskopOptions extends BaseTaskopOptions {
	readonly isolation: 'worker';
	readonly source: FileConfigSource;
}

export type CreateTaskopOptions = LocalTaskopOptions | WorkerTaskopOptions;

// Everything resolves against the directory of taskop.config.ts, not against `cwd`.
export interface TaskopPaths {
	readonly configDirectory: string;
	// ssh control sockets
	readonly controlDirectory: string;
	// what `localPath` resolves against
	readonly rootDirectory: string;
}

export interface HostInfo {
	readonly name: string;
	readonly description?: string;
	readonly jumpHost?: string;
}

export interface GroupInfo {
	readonly name: string;
	readonly hostNames: readonly string[];
}

export interface ModuleInfo {
	readonly name: string;
	readonly description?: string;
	// the tasks defined without a module
	readonly root: boolean;
	readonly taskIds: readonly string[];
}

export interface TaskInfo {
	readonly id: string;
	readonly moduleName: string;
	readonly name: string;
	readonly description?: string;
	readonly tags: readonly string[];
	readonly dangerous?: string;
	// absent — the hosts are chosen with `hosts` at run time
	readonly hostNames?: readonly string[];
	// `chooseFrom(…)`: without `hosts` they are chosen out of `hostNames`; absent — every host of `hostNames`
	readonly chooseHosts?: true;
	readonly dependsOn: readonly string[];
	// keys of the declared vars: `--var key=value`
	readonly vars: readonly string[];
}

export interface FlowInfo {
	readonly name: string;
	readonly description?: string;
	readonly hostNames: readonly string[];
	// a task may repeat
	readonly taskIds: readonly string[];
	// ids of the runs of `taskIds`, a repeat is `edge:health#2`
	readonly runIds: readonly string[];
}

export interface TaskopRunOptions {
	// the missing fields are off (`resolveRunMode`)
	readonly mode?: Partial<RunMode>;
	readonly interaction: Interaction;
	readonly signal?: AbortSignal;
}

export interface TaskopQueryOptions {
	readonly mode?: Partial<RunMode>;
	readonly signal?: AbortSignal;
}

export interface TaskopFactsOptions extends TaskopQueryOptions {
	// a host is done, in the order they finish; the result still has every host
	readonly onHost?: (host: CollectedHost<HostFacts>) => void;
}

export interface TaskopVarsOptions {
	// a host is resolved, in the order of the config; the result still has every host
	readonly onHost?: (host: InspectedHostVars) => void;
}

export interface ReloadResult {
	readonly load: ConfigLoadInfo;
	// the user code of the new config: what to watch for the next reload
	readonly files: readonly string[];
}

// The API of the core for every frontend. Arguments and results are data only: the facade can be served from another
// thread. Only the caller passes functions (`Interaction`, `AbortSignal`), and they stay on its side.
export interface Taskop {
	readonly load: ConfigLoadInfo;
	readonly paths: TaskopPaths;
	readonly defaults: Readonly<ConfigDefaults>;
	// the events of the session: of every run, starting with `run.created`; the listener of one run is `run.subscribe`
	subscribe: (listener: TaskopEventListener) => () => void;
	hosts: () => Promise<HostInfo[]>;
	groups: () => Promise<GroupInfo[]>;
	modules: () => Promise<ModuleInfo[]>;
	// only what is allowed on these hosts or groups; tasks without hosts can run anywhere, so they stay.
	// Unknown hosts in `query.hosts` — `HostFilterError`
	tasks: (query?: HostsQuery) => Promise<TaskInfo[]>;
	flows: (query?: HostsQuery) => Promise<FlowInfo[]>;
	// a plan with `hostChoice` is asked by the caller, then planned again with `hosts`
	plan: (selection: Selection, mode?: Partial<RunMode>) => Promise<Plan>;
	// resolves once the run is created: `run.subscribe` right after `await` gets every event, starting with `run.created`.
	// A plan with errors doesn't run: `run.rejected`, and `getResult` rejects with `PlanError`
	run: (target: Plan | Selection, options: TaskopRunOptions) => Promise<RunHandle>;
	exec: (command: ExecCommand, options: TaskopRunOptions) => Promise<RunHandle>;
	// the vars of hosts; with `selectors` — also the declared vars of their tasks, on the hosts `run` would choose.
	// Without selectors — the hosts of `hosts`, every host without it
	vars: (selection: Selection, mode?: Partial<RunMode>, options?: TaskopVarsOptions) => Promise<InspectedVars>;
	// hosts and groups; absent — every host
	facts: (query?: HostsQuery, options?: TaskopFactsOptions) => Promise<CollectedFromHosts<HostFacts>>;
	// hosts with a shared ssh connection still open, without connecting
	connections: () => Promise<string[]>;
	// hosts and groups; absent — every host
	disconnect: (query?: HostsQuery) => Promise<CloseConnectionsResult>;
	// `none` can't reload: `TaskopUnsupportedError`
	reload: () => Promise<ReloadResult>;
	close: () => Promise<void>;
}
