import type { VarProblem } from '../../shared/index.ts';
import { isLocalHost, LocalHostName } from '../built-in/index.ts';
import type { ValidatedConfig, ValidatedPreflightCheck } from '../config.types.ts';
import type { Host, VarSchemas } from '../define/index.ts';

import { collectDeclaredVars, toVarProblem } from './declared-vars.ts';
import type { VarOwner } from './declared-vars.ts';

const checkOnHosts = (
	config: ValidatedConfig,
	owner: VarOwner,
	schemas: VarSchemas,
	hostNames: readonly string[] | undefined,
): VarProblem[] => {
	const hosts: readonly Host[] = hostNames === undefined
		? config.hosts.filter((host) => !isLocalHost(host))
		: config.hosts.filter((host) => hostNames.includes(host.name));

	return hosts.flatMap((host) => (
		collectDeclaredVars(schemas, { config: config.vars ?? {}, host: host.vars, cli: {} })
			.errors
			.map((error) => toVarProblem(owner, host.name, error))
	));
};

// A check of modules — where their tasks may run (a task without hosts — anywhere), within the hosts of the check.
const preflightHostNames = (
	config: ValidatedConfig,
	{ hostNames, moduleNames }: ValidatedPreflightCheck,
): readonly string[] | undefined => {
	if (moduleNames === undefined) {
		return hostNames;
	}

	const tasks = config.tasks.filter((task) => moduleNames.includes(task.moduleName));
	const moduleHostNames = config.hosts
		.map((host) => host.name)
		.filter((hostName) => tasks.some((task) => (
			task.hostNames === undefined ? hostName !== LocalHostName : task.hostNames.includes(hostName)
		)));

	return moduleHostNames.filter((hostName) => hostNames === undefined || hostNames.includes(hostName));
};

// Every task and preflight check against every host it may run on (a task without hosts — against all of them), without
// `--var`: the test of a config that its vars fit. Functions are not called, their vars are checked while connecting.
export const validateConfigVars = (config: ValidatedConfig): VarProblem[] => [
	...config.tasks.flatMap((task) => (
		task.task.vars === undefined
			? []
			: checkOnHosts(config, { ownerKind: 'task', owner: task.id }, task.task.vars, task.hostNames)
	)),
	...config.preflight.flatMap((planned) => (
		planned.check.vars === undefined || !planned.check.host
			? []
			: checkOnHosts(
				config,
				{ ownerKind: 'preflight', owner: planned.check.name },
				planned.check.vars,
				preflightHostNames(config, planned),
			)
	)),
];
