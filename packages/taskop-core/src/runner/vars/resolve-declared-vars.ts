import { TaskopError } from 'taskop-shell/errors';

import { collectDeclaredVars, toVarProblem } from '../../config/index.ts';
import { dedupeTexts } from '../../shared/index.ts';

import type { Host, VarOwner, VarSchemas } from '../../config/index.ts';
import type { VarsRecord } from '../../context/index.ts';
import type { VarProblem } from '../../shared/index.ts';
import type { HostDeclaredVars, RunSession } from '../session/index.ts';

/** The declared vars of a host don't fit their schemas once its var functions are called. */
export class VarsValidationError extends TaskopError<'core.vars.validation', { readonly errors: readonly VarProblem[] }> {
	readonly errors: readonly VarProblem[];

	public constructor(errors: readonly VarProblem[]) {
		super('core.vars.validation', { errors });
		this.errors = errors;
	}
}

interface Collected {
	readonly entries: readonly (readonly [string, VarsRecord])[];
	readonly errors: readonly VarProblem[];
}

interface SchemasOwner {
	readonly id: string;
	readonly owner: VarOwner;
	readonly schemas: VarSchemas;
}

const collect = (session: RunSession, hostName: string, hostVars: VarsRecord, owners: readonly SchemasOwner[]): Collected => {
	const sources = { config: session.runContext.vars, host: hostVars, cli: session.mode.vars };
	const results = owners.map((owner) => ({ owner, collected: collectDeclaredVars(owner.schemas, sources) }));

	return {
		entries: results.map(({ owner, collected }) => [owner.id, collected.values] as const),
		errors: results.flatMap(({ owner, collected }) => [
			...collected.errors.map((error) => toVarProblem(owner.owner, hostName, error)),
			// resolved values are never functions: a function returned by a var function is not a value
			...collected.pendingKeys.map((key): VarProblem => ({
				code: 'core.vars.function-value',
				params: {
					key,
					level: undefined,
					ownerKind: owner.owner.ownerKind,
					owner: owner.owner.owner,
					hostName,
					path: undefined,
					detail: undefined,
				},
			})),
		]),
	};
};

// Once the functions of the host vars are called, before its first task: every task and check of the plan on the host
// gets its declared vars checked against its schemas. The plan already checked the plain values; here — the rest.
export const resolveDeclaredVars = (session: RunSession, host: Host, hostVars: VarsRecord): HostDeclaredVars => {
	const runIds = new Set(session.plan.hosts.find((planned) => planned.name === host.name)?.taskIds);
	const taskIds = new Set(session.plan.tasks.filter((run) => runIds.has(run.id)).map((run) => run.taskId));
	const tasks = collect(session, host.name, hostVars, session.config.tasks.flatMap((task) => (
		taskIds.has(task.id) && task.task.vars !== undefined
			? [{ id: task.id, owner: { ownerKind: 'task', owner: task.id }, schemas: task.task.vars }]
			: []
	)));
	const checks = collect(session, host.name, hostVars, session.plan.preflight.flatMap((planned) => {
		const check = session.config.preflight.find((item) => item.check.name === planned.name)?.check;

		return planned.hostNames.includes(host.name) && check?.vars !== undefined && check.host
			? [{ id: check.name, owner: { ownerKind: 'preflight', owner: check.name }, schemas: check.vars }]
			: [];
	}));
	const errors = dedupeTexts([...tasks.errors, ...checks.errors]);

	if (errors.length > 0) {
		throw new VarsValidationError(errors);
	}

	return { tasks: new Map(tasks.entries), checks: new Map(checks.entries) };
};

// read by inspection and promise checks, not by the task
const IgnoredKeys = new Set(['then', 'toJSON', 'constructor', 'asymmetricMatch', '$$typeof', 'nodeType']);

// `ctx.vars` of a task: reading a var the task doesn't declare works, but is reported once per key — a task must
// declare what it needs.
export const watchUndeclaredVars = (vars: VarsRecord, declaredKeys: readonly string[], report: (key: string) => void): VarsRecord => {
	const reported = new Set<string>();

	return new Proxy(vars, {
		get: (target, key, receiver): unknown => {
			if (typeof key === 'string' && !declaredKeys.includes(key) && !IgnoredKeys.has(key) && !reported.has(key)) {
				reported.add(key);
				report(key);
			}

			return Reflect.get(target, key, receiver) as unknown;
		},
	});
};
