import { Value } from 'typebox/value';

import { collectDeclaredVars, toVarProblem } from '../config/index.ts';
import type { Host, ValidatedConfig, VarOwner, VarSchemas, VarsDefinition } from '../config/index.ts';
import type { RunMode } from '../context/index.ts';
import { dedupeTexts } from '../shared/index.ts';
import type { CoreIssue } from '../shared/index.ts';

import type { PlanEntry } from './plan-entry.ts';
import type { PlannedPreflightCheck, PlannedVar } from './plan.types.ts';

export interface PlanVars {
	readonly vars: readonly PlannedVar[];
	readonly errors: readonly CoreIssue[];
}

// Who declares vars in the plan and where it runs: a run of a task or a preflight check with `host`.
interface VarsOwner {
	// who it is, for the errors
	readonly owner: VarOwner;
	// the task id or the check name, for `PlannedVar.owner`
	readonly id: string;
	readonly schemas: VarSchemas;
	readonly hostNames: readonly string[];
}

const describeValue = (value: unknown): Pick<PlannedVar, 'kind' | 'value'> => {
	if (typeof value === 'function') {
		return { kind: 'function' };
	}

	if (value === undefined) {
		return { kind: 'unset' };
	}

	return { kind: 'value', value: typeof value === 'string' ? value : JSON.stringify(value) };
};

const collectOwners = (
	config: ValidatedConfig,
	entries: readonly PlanEntry[],
	preflight: readonly PlannedPreflightCheck[],
): VarsOwner[] => [
	...entries.flatMap(({ task, hostNames }): VarsOwner[] => (
		task.task.vars === undefined
			? []
			: [{ owner: { ownerKind: 'task', owner: task.id }, id: task.id, schemas: task.task.vars, hostNames }]
	)),
	...preflight.flatMap((planned): VarsOwner[] => {
		const check = config.preflight.find((item) => item.check.name === planned.name)?.check;

		return check?.vars === undefined || !check.host
			? []
			: [{ owner: { ownerKind: 'preflight', owner: check.name }, id: check.name, schemas: check.vars, hostNames: planned.hostNames }];
	}),
];

// Every level that sets the key, from the least specific; nothing at all — one `unset` line of the first owner.
const plannedForKey = (
	key: string,
	owners: readonly VarsOwner[],
	configVars: VarsDefinition,
	hosts: readonly Host[],
	cliVars: RunMode['vars'],
): PlannedVar[] => {
	const declaring = owners.filter((owner) => Object.hasOwn(owner.schemas, key));
	const defaults = declaring.flatMap((owner): PlannedVar[] => {
		const fallback: unknown = Value.Default(owner.schemas[key], undefined);

		return fallback === undefined ? [] : [{ key, level: 'default', owner: owner.id, ...describeValue(fallback) }];
	});
	const levels: PlannedVar[] = [...defaults];

	if (configVars[key] !== undefined) {
		levels.push({ key, level: 'config', ...describeValue(configVars[key]) });
	}

	hosts
		.filter((host) => host.vars[key] !== undefined)
		.forEach((host) => {
			levels.push({ key, level: 'host', owner: host.name, ...describeValue(host.vars[key]) });
		});

	if (Object.hasOwn(cliVars, key)) {
		levels.push({ key, level: 'cli', kind: 'value', value: cliVars[key] });
	}

	return levels.length > 0 ? levels : [{ key, level: 'default', owner: declaring[0]?.id ?? '', kind: 'unset' }];
};

const findUndeclaredCliVars = (cliVars: RunMode['vars'], declaredKeys: readonly string[]): CoreIssue[] =>
	Object.keys(cliVars)
		.filter((key) => !declaredKeys.includes(key))
		.map((key): CoreIssue => ({ code: 'core.vars.unknown-cli', params: { key, declaredKeys } }));

// Before connecting: every pair «host × task» with the values known now; functions are checked once resolved.
const findVarErrors = (config: ValidatedConfig, owners: readonly VarsOwner[], cliVars: RunMode['vars']): CoreIssue[] => {
	const hostsByName = new Map(config.hosts.map((host) => [host.name, host]));
	const problems = owners.flatMap((owner) => owner.hostNames.flatMap((hostName) => {
		const host = hostsByName.get(hostName);

		return host
			? collectDeclaredVars(owner.schemas, { config: config.vars ?? {}, host: host.vars, cli: cliVars })
				.errors
				.map((error) => toVarProblem(owner.owner, hostName, error))
			: [];
	}));

	// a `--var` error names no host: it is the same on each of them
	return dedupeTexts(problems);
};

// The declared vars of the tasks and checks of the plan with every level that sets them, and the errors: a `--var` nobody
// declares (a typo must not pass silently) and values that don't fit the schemas.
export const planVars = (
	config: ValidatedConfig,
	entries: readonly PlanEntry[],
	preflight: readonly PlannedPreflightCheck[],
	cliVars: RunMode['vars'],
): PlanVars => {
	const owners = collectOwners(config, entries, preflight);
	const declaredKeys = [...new Set(owners.flatMap((owner) => Object.keys(owner.schemas)))];
	const planHostNames = new Set(owners.flatMap((owner) => owner.hostNames));
	const hosts = config.hosts.filter((host) => planHostNames.has(host.name));

	return {
		vars: declaredKeys.flatMap((key) => plannedForKey(key, owners, config.vars ?? {}, hosts, cliVars)),
		errors: [...findUndeclaredCliVars(cliVars, declaredKeys), ...findVarErrors(config, owners, cliVars)],
	};
};
