import type { CoreIssue } from '../../../shared/index.ts';
import type { ValidatedTask } from '../../config.types.ts';
import { findDependencyCycles } from '../find-dependency-cycles.ts';
import type { TaskEntries, TaskEntry } from '../validate.types.ts';

const validateEntryDependencies = (entry: TaskEntry, entriesByTask: TaskEntries): CoreIssue[] =>
	(entry.task.dependsOn ?? [])
		.filter((dependency) => !entriesByTask.has(dependency))
		.map((dependency): CoreIssue => (
			{ code: 'core.config.unknown-dependency', params: { dependency: dependency.name, taskId: entry.id } }
		));

export const validateDependencies = (entries: readonly TaskEntry[], entriesByTask: TaskEntries): CoreIssue[] =>
	entries.flatMap((entry) => validateEntryDependencies(entry, entriesByTask));

export const validateDependencyCycles = (tasks: readonly ValidatedTask[]): CoreIssue[] => {
	const dependencies = new Map(tasks.map((task) => [task.id, task.dependsOn]));

	return findDependencyCycles(dependencies)
		.map((cycle): CoreIssue => ({ code: 'core.config.dependency-cycle', params: { taskIds: cycle } }));
};
