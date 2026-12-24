import type { Module, Task } from '../define/index.ts';

import type { TaskEntries } from './validate.types.ts';

export const toTaskId = (module: Module, task: Task): string => `${module.name}:${task.name}`;

export const moduleTaskIds = (module: Module): string[] => module.tasks.map((task) => toTaskId(module, task));

// The id of a task object in the plan; `undefined` — the task is in no module of the config.
export const findTaskId = (task: Task, entriesByTask: TaskEntries): string | undefined => entriesByTask.get(task)?.[0].id;
