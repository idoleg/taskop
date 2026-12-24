import type { Static, TObject, TSchema } from 'typebox';

import type {
	HostVarsContext,
	PreflightContext,
	RunContext,
	TaskContext,
	VarsContext,
} from '../../context/index.ts';
import type { Duration } from '../../shared/index.ts';

// Its `run` takes the context of a deferred action, so the type lives in `context`; the queue of the host holds it.
export type { DeferredAction } from '../../context/index.ts';

export type Resolvable<Value, Context = RunContext> = Value | ((ctx: Context) => Promise<Value> | Value);

export interface HostConnection {
	readonly host: Resolvable<string>;
	readonly port?: Resolvable<number>;
	readonly user?: Resolvable<string>;
	readonly jumpHost?: Host;
	readonly become?: boolean;
	// how long ssh waits for the connection: `DefaultConnectTimeoutMs` (10s) by default, `0` — as long as the system does
	readonly connectTimeout?: Duration;
}

// A var of the config or a host is a value or, like `connection`, a function: the runner calls it before connecting,
// so contexts get plain data. Not `unknown`: a union with a function type keeps `ctx` of a function contextually typed.
export type VarDefinition<Context = RunContext>
	= | ((ctx: Context) => unknown)
		| boolean
		| number
		| object
		| string
		| null
		| undefined;

// Functions of the config vars get `VarsContext`, of host vars — `HostVarsContext`: the config vars and the connection.
export type VarsDefinition<Context = RunContext> = Readonly<Record<string, VarDefinition<Context>>>;

// What a task or a check declares it needs: TypeBox schemas by key — the type of the second argument, the check
// at run time and the `default` at once.
export type VarSchemas = Readonly<Record<string, TSchema>>;

// The second argument of `run`: `Type.Optional` keys may be absent, the others are always there.
// TypeBox gives an empty object schema a static type of its own, hence the empty case apart.
export type DeclaredVars<Schemas extends VarSchemas> = [keyof Schemas] extends [never]
	? Readonly<Record<never, never>>
	: Readonly<Static<TObject<Schemas>>>;

export interface Host {
	readonly kind: 'host';
	readonly name: string;
	// next to the name in `taskop list`
	readonly description?: string;
	readonly connection: HostConnection;
	readonly bootstrapConnection?: Partial<HostConnection>;
	readonly vars: VarsDefinition<HostVarsContext>;
}

export interface Group {
	readonly kind: 'group';
	readonly name: string;
	readonly hosts: readonly HostSelectorItem[];
}

export type HostSelectorItem = Group | Host;

export type HostSelector = HostSelectorItem | readonly HostSelectorItem[];

/** Made by `chooseFrom`: the task runs only on the hosts chosen at run time, out of `hosts`. */
export interface HostChoiceSelector {
	readonly kind: 'choice';
	readonly hosts: HostSelector;
}

// Absent on a task and its module — the task runs only on the hosts of `--hosts`, any of the registered ones.
export type TaskHosts = HostChoiceSelector | HostSelector;

// `run` is a method so that tasks with specific vars stay assignable to `Task` (method parameters are bivariant).
export interface Task<Schemas extends VarSchemas = VarSchemas> {
	readonly name: string;
	readonly description?: string;
	readonly hosts?: TaskHosts;
	readonly tags?: readonly string[];
	readonly dependsOn?: readonly Task[];
	readonly dangerous?: string;
	// what the task needs: a `default` of the schema < the config < the host < `--var`
	readonly vars?: Schemas;
	run(ctx: TaskContext, vars: DeclaredVars<Schemas>): Promise<void>;
}

export interface Module {
	readonly name: string;
	readonly description?: string;
	// the default of its tasks
	readonly hosts?: TaskHosts;
	readonly tasks: readonly Task[];
	// like `preflight` of the config, but only in a plan with its tasks and only on their hosts: a check that needs what
	// the earlier modules set up (docker, `op`) doesn't fail the plans that set it up
	readonly preflight?: readonly PreflightCheck[];
}

// A whole module stands for its tasks in the order of the module.
export type FlowItem = Module | Task;

// A job like "set up a new server": tasks of different modules in the order of the job, on its hosts.
// The tasks keep their ids (`base:sshd`); a task may come several times, e.g. a check before and after a reboot.
export interface Flow {
	readonly kind: 'flow';
	readonly name: string;
	readonly description?: string;
	readonly hosts: HostSelector;
	readonly tasks: readonly FlowItem[];
}

// `host` gets the declared vars like a task; `run` has no host, hence no vars of its own.
export interface PreflightCheck<Schemas extends VarSchemas = VarSchemas> {
	readonly name: string;
	readonly hosts?: HostSelector;
	readonly vars?: Schemas;
	run?(ctx: RunContext): Promise<void>;
	host?(ctx: PreflightContext, vars: DeclaredVars<Schemas>): Promise<void>;
}

export interface ConfigDefaults {
	readonly logDirectory: string;
	// parallel hosts: disabled until implemented
	// readonly parallel: number;
	readonly slowThresholdMs: number;
	// how long ssh connections outlive a run, so the next one starts without connecting ('10m'); absent — closed
	// at the end of every run. `taskop list` shows them, `taskop disconnect` closes them
	readonly keepConnections?: Duration;
}

export interface Config {
	readonly hosts: readonly Host[];
	readonly groups?: readonly Group[];
	readonly modules: readonly Module[];
	// tasks without a module: ids and selectors `:name`; such a task can't be in a module too
	readonly tasks?: readonly Task[];
	readonly flows?: readonly Flow[];
	readonly preflight?: readonly PreflightCheck[];
	readonly vars?: VarsDefinition<VarsContext>;
	readonly defaults?: Partial<ConfigDefaults>;
}
