import type { TaskContext } from '../../context/index.ts';

import type { DeclaredVars, Task, TaskHosts, VarSchemas } from './define.types.ts';

export interface TaskDefinition<Schemas extends VarSchemas> {
	name: string;
	description?: string;
	hosts?: TaskHosts;
	tags?: readonly string[];
	dependsOn?: readonly Task[];
	dangerous?: string;
	vars?: Schemas;
	run: (ctx: TaskContext, vars: DeclaredVars<Schemas>) => Promise<void>;
}

export const defineTask = <Schemas extends VarSchemas = Record<never, never>>(definition: TaskDefinition<Schemas>): Task<Schemas> =>
	definition;
