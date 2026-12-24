import type { Taskop } from 'taskop-core/client';

import type { TaskListData } from '../../../views/index.ts';

/**
 * Reads what `taskop list` shows from the facade.
 * `filter` — only tasks allowed on these hosts or groups; tasks without hosts can run anywhere, so they stay.
 */
export const readTaskList = async (taskop: Taskop, filter?: readonly string[]): Promise<TaskListData> => {
	const [hosts, groups, modules, tasks, flows] = await Promise.all([
		taskop.hosts(),
		taskop.groups(),
		taskop.modules(),
		taskop.tasks({ hosts: filter }),
		taskop.flows({ hosts: filter }),
	]);

	return { hosts, groups, modules, tasks, flows };
};
