import type { PreflightContext, RunContext } from '../../context/index.ts';

import type { DeclaredVars, HostSelector, PreflightCheck, VarSchemas } from './define.types.ts';

export interface CheckDefinition<Schemas extends VarSchemas> {
	name: string;
	hosts?: HostSelector;
	vars?: Schemas;
	run?: (ctx: RunContext) => Promise<void>;
	host?: (ctx: PreflightContext, vars: DeclaredVars<Schemas>) => Promise<void>;
}

export const defineCheck = <Schemas extends VarSchemas = Record<never, never>>(
	definition: CheckDefinition<Schemas>,
): PreflightCheck<Schemas> => definition;
