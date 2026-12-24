import type { ValidatedTask } from '../config/index.ts';
import type { CoreIssue, CoreText } from '../shared/index.ts';

import type { HostChoice, PlannedFlow } from './plan.types.ts';

// One run of a task on its hosts: both a selection of modules and a flow turn into a list of these.
export interface PlanEntry {
	// the id of the run: the task id, or `edge:health#2` for a repeat in a flow
	readonly id: string;
	readonly task: ValidatedTask;
	readonly hostNames: readonly string[];
}

// What a selection gives before `--start-at`, the hosts of the plan and its vars are worked out.
export interface SelectedEntries {
	// in the order they run
	readonly entries: readonly PlanEntry[];
	// ids of the runs whose dangerous tasks are confirmed with `!`
	readonly confirmedIds: ReadonlySet<string>;
	readonly warnings: readonly CoreText[];
	readonly errors: readonly CoreIssue[];
	readonly hostChoice?: HostChoice;
	readonly flow?: PlannedFlow;
}
