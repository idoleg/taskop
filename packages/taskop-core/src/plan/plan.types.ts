import type { VarLevel } from '../config/index.ts';
import type { CoreIssue, CoreText } from '../shared/index.ts';

// One run of a task. A flow may run a task again: the repeat gets its own id `edge:health#2`, so its events,
// state and report stay apart; `taskId` is the task of the config either way.
export interface PlannedTask {
	readonly id: string;
	readonly taskId: string;
	readonly moduleName: string;
	readonly name: string;
	readonly description?: string;
	readonly tags: readonly string[];
	readonly dangerous?: string;
	// a dangerous task selected with `!` (`docker:restart!`): it runs without asking
	readonly confirmed?: true;
}

export interface PlannedHost {
	readonly name: string;
	// ids of `PlannedTask`, in the order they run
	readonly taskIds: readonly string[];
}

export interface PlannedFlow {
	readonly name: string;
	readonly description?: string;
}

export interface PlannedPreflightCheck {
	readonly name: string;
	// the check has `run`: it runs once for the whole run
	readonly runsOnce: boolean;
	// where `host` runs: the hosts of the check intersected with the hosts of the plan
	readonly hostNames: readonly string[];
}

// The same structure for every frontend: CLI flags and TUI checkboxes map into it.
export interface Selection {
	// `base`, `base:sshd`, `base:*`, `*:ufw`; a trailing `!` confirms the dangerous tasks of the selector.
	// `@setup` — a flow: the only selector of the run
	readonly selectors: readonly string[];
	// names of hosts and groups, including `all`
	readonly hosts?: readonly string[];
	readonly tags?: readonly string[];
	readonly skipTags?: readonly string[];
	// skip every task before this one
	readonly startAt?: string;
	// add unselected `dependsOn` tasks instead of warning about them
	readonly withDeps?: boolean;
}

// Requests without tasks to select take hosts in the same form.
export type HostsQuery = Pick<Selection, 'hosts'>;
export type RequiredHostsQuery = Required<HostsQuery>;

// A one-off command of `taskop exec`: the core builds its task, a function can't be sent to a worker.
export interface ExecCommand extends RequiredHostsQuery {
	readonly command: string;
}

// What a run was started with: the log and the history of runs show it as a command.
export type RunRequest
	= | { readonly kind: 'exec'; readonly exec: ExecCommand }
		| { readonly kind: 'run'; readonly selection: Selection };

// Tasks with `hosts: chooseFrom(…)` selected without `--hosts`: a frontend may ask and plan again with `hosts`.
export interface HostChoice {
	readonly taskIds: readonly string[];
	// every host these tasks are allowed on
	readonly hostNames: readonly string[];
}

// A declared var as it is known before the run: functions and secrets get their values only while running.
export interface PlannedVar {
	readonly key: string;
	readonly level: VarLevel;
	// the task id or the check name for `default`, the host name for `host`
	readonly owner?: string;
	// `function` — computed at the start of the run; `unset` — nothing sets it (an optional var)
	readonly kind: 'function' | 'unset' | 'value';
	readonly value?: string;
}

export interface Plan {
	// what the plan was made from: a run of the plan knows its command without the caller
	readonly selection: Selection;
	// the run of a flow: the tasks are in its order
	readonly flow?: PlannedFlow;
	readonly tasks: readonly PlannedTask[];
	readonly hosts: readonly PlannedHost[];
	readonly preflight: readonly PlannedPreflightCheck[];
	// every var the tasks and checks of the plan declare, by key and then by level
	readonly vars: readonly PlannedVar[];
	readonly warnings: readonly CoreText[];
	// a host choice is an error too: such a plan can't run as it is
	readonly errors: readonly CoreIssue[];
	readonly hostChoice?: HostChoice;
}
