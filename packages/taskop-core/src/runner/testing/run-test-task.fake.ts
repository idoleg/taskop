import { collectDeclaredVars, toVarProblem } from '../../config/index.ts';

import type { DeclaredVars, PreflightCheck, Task, VarOwner, VarSchemas } from '../../config/index.ts';
import type { PreflightContext, TaskContext, VarsRecord } from '../../context/index.ts';
import { VarsValidationError } from '../vars/index.ts';

import { createTestContext } from './context.fake.ts';
import type { TestContext, TestContextOptions } from './context.fake.ts';

// The declared vars and anything else `ctx.vars` should show. Partial: a schema `default` fills a missing key,
// and a missing required one fails the test like it fails a plan.
export type TestVars<Schemas extends VarSchemas> = Partial<DeclaredVars<Schemas>> & VarsRecord;

export interface TestTaskOptions<Schemas extends VarSchemas> extends Omit<TestContextOptions<'task'>, 'kind' | 'vars'> {
	vars?: TestVars<Schemas>;
}

export interface TestCheckOptions<Schemas extends VarSchemas> extends Omit<TestContextOptions<'preflight'>, 'kind' | 'name' | 'vars'> {
	vars?: TestVars<Schemas>;
}

export interface TestTaskRun<Context extends PreflightContext | TaskContext> extends TestContext<Context> {
	// what `run` got as its second argument: checked against the schemas, with their defaults
	readonly vars: VarsRecord;
}

// Like the runner: `--var` of `mode.vars` over the given values over the defaults, checked against the schemas.
const prepareVars = (owner: VarOwner, schemas: VarSchemas, vars: VarsRecord, cliVars: Readonly<Record<string, string>>): VarsRecord => {
	const collected = collectDeclaredVars(schemas, { config: {}, host: vars, cli: cliVars });

	if (collected.errors.length > 0) {
		throw new VarsValidationError(collected.errors.map((error) => toVarProblem(owner, undefined, error)));
	}

	return collected.values;
};

// Calls the task as the runner would: its declared vars checked against its schemas as the second argument of `run`,
// and over the given ones in `ctx.vars`. Rejects with the error of the task.
// The schemas come from the task alone: the given vars are checked against them, they don't widen them.
export const runTestTask = async <Schemas extends VarSchemas>(
	task: Task<Schemas>,
	options: TestTaskOptions<NoInfer<Schemas>> = {},
): Promise<TestTaskRun<TaskContext>> => {
	const given = options.vars ?? {};
	const declared = prepareVars({ ownerKind: 'task', owner: task.name }, task.vars ?? {}, given, options.mode?.vars ?? {});
	const test = createTestContext({ ...options, kind: 'task', vars: { ...given, ...declared } });

	await task.run(test.ctx, declared as DeclaredVars<Schemas>);

	return { ...test, vars: declared };
};

// The same for `host` of a preflight check.
export const runTestCheck = async <Schemas extends VarSchemas>(
	check: PreflightCheck<Schemas>,
	options: TestCheckOptions<NoInfer<Schemas>> = {},
): Promise<TestTaskRun<PreflightContext>> => {
	const given = options.vars ?? {};
	const declared = prepareVars({ ownerKind: 'preflight', owner: check.name }, check.vars ?? {}, given, options.mode?.vars ?? {});
	const test = createTestContext({ ...options, kind: 'preflight', vars: { ...given, ...declared } });

	await check.host?.(test.ctx, declared as DeclaredVars<Schemas>);

	return { ...test, vars: declared };
};
