import { allHosts, isLocalHost, localHost } from '../built-in/index.ts';
import type { ValidatedTask } from '../config.types.ts';
import type { Config, ConfigDefaults, Host, Module } from '../define/index.ts';
import { isHostChoice, resolveHostNames, selectsLocalHost, toHostSelector } from '../select/index.ts';
import type { HostRegistry } from '../select/index.ts';

import { normalizeFlow } from './normalize-flows.ts';
import { findTaskId, toTaskId } from './task-ids.ts';
import { RootModuleName } from './validate.constants.ts';
import type { NormalizedConfig, PreflightCheckLists, PreflightEntry, TaskEntries, TaskEntry } from './validate.types.ts';

const BuiltInDefaults: ConfigDefaults = {
	logDirectory: '.taskop/logs',
	// parallel hosts: disabled until implemented
	// parallel: 1,
	slowThresholdMs: 10_000,
};

// `defineConfig({ tasks })`: a module without a name, so every rule of modules applies to them as they are.
// First, so lists show them before the modules.
const withRootModule = (config: Config): readonly Module[] => {
	if (config.tasks === undefined || config.tasks.length === 0) {
		return config.modules;
	}

	return [{ name: RootModuleName, tasks: config.tasks }, ...config.modules];
};

const collectPreflight = (config: Config, modules: readonly Module[]): PreflightEntry[] => {
	const configChecks = (config.preflight ?? []).map((check) => ({ check, moduleName: undefined }));
	const moduleChecks = modules.flatMap((module) =>
		(module.preflight ?? []).map((check) => ({ check, moduleName: module.name })));

	return [...configChecks, ...moduleChecks];
};

const groupPreflightChecks = (entries: readonly PreflightEntry[]): PreflightCheckLists[] =>
	[...new Set(entries.map((entry) => entry.check))].map((check) => ({
		check,
		moduleNames: entries
			.filter((entry) => entry.check === check)
			.map((entry) => entry.moduleName),
	}));

// `localHost` is registered by the config that uses it: the configs without it list and plan as before.
const usesLocalHost = (config: Config, modules: readonly Module[], preflight: readonly PreflightEntry[]): boolean => [
	...modules.flatMap((module) => [module.hosts, ...module.tasks.map((task) => task.hosts)]),
	...preflight.map((entry) => entry.check.hosts),
	...(config.flows ?? []).map((flow) => flow.hosts),
].some(selectsLocalHost);

const createRegistry = (config: Config, modules: readonly Module[], preflight: readonly PreflightEntry[]): HostRegistry => {
	const hosts: Host[] = config.hosts.filter((host) => !isLocalHost(host));

	if (usesLocalHost(config, modules, preflight)) {
		hosts.push(localHost);
	}

	return {
		hosts,
		groups: (config.groups ?? []).filter((group) => group !== allHosts),
	};
};

const toValidatedTask = (entry: TaskEntry, registry: HostRegistry, entriesByTask: TaskEntries): ValidatedTask => {
	const { id, module, task } = entry;
	const hosts = task.hosts ?? module.hosts;
	let hostNames: string[] | undefined;

	if (hosts !== undefined) {
		hostNames = resolveHostNames(toHostSelector(hosts), registry);
	}

	return {
		id,
		moduleName: module.name,
		task,
		hostNames,
		chooseHosts: hosts !== undefined && isHostChoice(hosts),
		dependsOn: (task.dependsOn ?? [])
			.map((dependency) => findTaskId(dependency, entriesByTask))
			.filter((dependencyId) => dependencyId !== undefined),
	};
};

const mergeDefaults = (defaults: Partial<ConfigDefaults> | undefined): ConfigDefaults => ({
	logDirectory: defaults?.logDirectory ?? BuiltInDefaults.logDirectory,
	// parallel hosts: disabled until implemented
	// parallel: defaults?.parallel ?? BuiltInDefaults.parallel,
	slowThresholdMs: defaults?.slowThresholdMs ?? BuiltInDefaults.slowThresholdMs,
	keepConnections: defaults?.keepConnections,
});

/** Resolves the config once for the rules and the result: modules, the registry, task ids, defaults, preflight. */
export const normalizeConfig = (config: Config): NormalizedConfig => {
	const modules = withRootModule(config);
	const preflight = collectPreflight(config, modules);
	const registry = createRegistry(config, modules, preflight);
	const entries: TaskEntry[] = modules.flatMap((module) =>
		module.tasks.map((task) => ({ id: toTaskId(module, task), module, task })));
	const entriesByTask = Map.groupBy(entries, (entry) => entry.task);
	const flowModules = config.modules;
	const flowContext = { registry, modules: flowModules, entriesByTask };

	return {
		config,
		modules,
		flowModules,
		registry,
		entries,
		entriesByTask,
		tasks: entries.map((entry) => toValidatedTask(entry, registry, entriesByTask)),
		flows: (config.flows ?? []).map((flow) => normalizeFlow(flow, flowContext)),
		preflight,
		preflightChecks: groupPreflightChecks(preflight),
		defaults: mergeDefaults(config.defaults),
	};
};
