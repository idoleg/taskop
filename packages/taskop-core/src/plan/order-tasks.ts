import type { ValidatedTask } from '../config/index.ts';
import type { CoreText } from '../shared/index.ts';

// One run a selector asked for: every match of every selector is a run of its own, so `edge edge:health` runs health twice.
export interface SelectedRun {
	readonly task: ValidatedTask;
	// `!` of its selector, for a dangerous task
	readonly confirmed: boolean;
}

export interface OrderedRuns {
	readonly runs: readonly SelectedRun[];
	readonly warnings: readonly CoreText[];
}

// The order of the selectors; `dependsOn` is the only thing that moves a run. A dependency that has not run
// yet comes right before the first run that needs it: its next selected run is moved there, or with `--with-deps`
// an unselected one is added. A dependency that ran earlier satisfies every later run, repeats included.
// Cycles are rejected when the config is loaded, so the recursion ends.
export const orderRuns = (
	selected: readonly SelectedRun[],
	tasksById: ReadonlyMap<string, ValidatedTask>,
	withDeps: boolean,
): OrderedRuns => {
	const remaining = [...selected];
	const ordered: SelectedRun[] = [];
	const done = new Set<string>();
	const warnings: CoreText[] = [];

	const place = (run: SelectedRun): void => {
		run.task.dependsOn.forEach((dependencyId) => {
			// checked here, not filtered up front: placing one dependency may place another one too
			if (done.has(dependencyId)) {
				return;
			}

			const laterIndex = remaining.findIndex((item) => item.task.id === dependencyId);
			const dependency = tasksById.get(dependencyId);

			if (laterIndex !== -1) {
				warnings.push({ code: 'core.plan.dependency-moved', params: { dependencyId, taskId: run.task.id } });
				place(remaining.splice(laterIndex, 1)[0]);
			} else if (withDeps && dependency) {
				place({ task: dependency, confirmed: false });
			}
		});

		ordered.push(run);
		done.add(run.task.id);
	};

	const placeRemaining = (): void => {
		const next = remaining.shift();

		if (next) {
			place(next);
			placeRemaining();
		}
	};

	placeRemaining();

	return { runs: ordered, warnings };
};
