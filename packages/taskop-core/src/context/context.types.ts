// Every var of every level without types, like `$attrs` in Vue: a task gets its declared vars typed as the second
// argument of `run`, and reads `ctx.vars` only at its own risk.
export type VarsRecord = Readonly<Record<string, unknown>>;

export interface RunMode {
	readonly check: boolean;
	readonly diff: boolean;
	readonly step: boolean;
	// parallel hosts: disabled until implemented
	// readonly parallel: number;
	readonly failFast: boolean;
	readonly forceDeferred: boolean;
	readonly bootstrap: boolean;
	readonly timeoutMs: number | undefined;
	readonly vars: Readonly<Record<string, string>>;
	readonly preflightOnly: boolean;
	// the checks of `preflight` are not run, the tasks start right after connecting; the vars of the run are still resolved
	readonly skipPreflight: boolean;
}

export interface RunData {
	readonly mode: Readonly<RunMode>;
	/**
	 * Aborted when the run is: Ctrl+C, the facade's `signal`, `--step` → abort. The vars query (`taskop vars`) resolves
	 * vars with a signal that never aborts.
	 */
	readonly signal: AbortSignal;
}

// The connection of the host as the config sets it, values resolved. Never the `bootstrapConnection`: a task sets
// the host up for the regular connection even in a `--bootstrap` run (`base:sshd` moves ssh to this port).
export interface ContextConnection {
	readonly host: string;
	// 22 when the config doesn't set it
	readonly port: number;
	readonly user?: string;
	readonly become: boolean;
}

export interface ContextHost {
	readonly name: string;
	readonly connection: ContextConnection;
	// what a `--bootstrap` run connected with (`connection` + `bootstrapConnection`); absent without `--bootstrap`
	// or when it changes nothing. Where the commands go now — `connection(ctx).current()`: it changes during a task
	readonly bootstrapConnection?: ContextConnection;
}

export interface HostData extends RunData {
	/**
	 * Aborted when the run is or when this task, check or deferred action ends (the reason is `ContextExpiredError`).
	 * Pass it to waits (`setTimeout` of `node:timers/promises`, `fetch`, `events.once`): they end with the task.
	 * Work left without `await` rejects then with the reason in its `cause` and becomes a `log` warning of the run
	 * (`core.context.abandoned-work`) through the facade's `unhandledRejection` listener, not a crash; other unhandled
	 * rejections stay Node's. Questions of `ask` are withdrawn by it too.
	 */
	readonly signal: AbortSignal;
	readonly host: ContextHost;
	// the config < the host < `--var`, and in a task its declared vars over them
	readonly vars: VarsRecord;
}

export interface RunContext extends RunData {
	readonly kind: 'run';
	// the vars of the config with `--var`
	readonly vars: VarsRecord;
}

// What functions of the config vars get: they run while these vars are being resolved, so a RunContext
// without `vars` — reading a neighbour var there is a type error instead of `undefined` at run time.
export type VarsContext = Omit<RunContext, 'vars'>;

// What functions of the host vars get: the run with the config vars, and the host with its connection already resolved
// (the regular one even with `--bootstrap`, as tasks see it), so a var can be built from the address of its host.
export interface HostVarsContext extends RunContext {
	readonly host: Pick<ContextHost, 'connection' | 'name'>;
}

export interface PreflightContext extends HostData {
	readonly kind: 'preflight';
}

export interface TaskContext extends HostData {
	readonly kind: 'task';
	readonly taskId: string;
}

export interface DeferredActionContext extends HostData {
	readonly kind: 'deferred';
	readonly actionName: string;
}

export interface DeferredAction<Payload = void> {
	readonly name: string;
	run(ctx: DeferredActionContext, payloads: readonly Payload[]): Promise<void>;
}

// Which contexts a function accepts is decided by its parameter type: a wrong context is a compile error.
export type AnyContext = DeferredActionContext | PreflightContext | RunContext | TaskContext;

// `remote`, `facts`: everything bound to a host
export type HostContext = DeferredActionContext | PreflightContext | TaskContext;

// `ensure` and operations that change a host
export type ChangeContext = DeferredActionContext | TaskContext;

export type ContextKind = AnyContext['kind'];
