import { allHosts } from '../built-in/index.ts';
import type { ValidatedConfig, ValidatedPreflightCheck } from '../config.types.ts';
import { resolveHostNames } from '../select/index.ts';
import type { HostRegistry } from '../select/index.ts';

import { moduleTaskIds } from './task-ids.ts';
import type { NormalizedConfig, PreflightCheckLists } from './validate.types.ts';

// A check of `preflight` of the config runs everywhere, whichever modules list it too.
const toPreflightModuleNames = (moduleNames: readonly (string | undefined)[]): string[] | undefined => {
	if (moduleNames.includes(undefined)) {
		return undefined;
	}

	return moduleNames.filter((moduleName) => moduleName !== undefined);
};

const toValidatedPreflight = (lists: PreflightCheckLists, registry: HostRegistry): ValidatedPreflightCheck => {
	const { check, moduleNames } = lists;
	let hostNames: string[] | undefined;

	if (check.hosts !== undefined) {
		hostNames = resolveHostNames(check.hosts, registry);
	}

	return {
		check,
		hostNames,
		moduleNames: toPreflightModuleNames(moduleNames),
	};
};

/** `ValidatedConfig` of a normalized config that passed every rule. */
export const buildValidatedConfig = (normalized: NormalizedConfig): ValidatedConfig => {
	const { config, modules, registry, tasks, flows, preflightChecks, defaults } = normalized;

	return {
		hosts: registry.hosts,
		groups: [allHosts, ...registry.groups].map((group) => ({
			name: group.name,
			hostNames: resolveHostNames(group, registry),
		})),
		modules: modules.map((module) => ({ module, taskIds: moduleTaskIds(module) })),
		tasks,
		flows: flows.map((entry) => entry.validated),
		preflight: preflightChecks.map((lists) => toValidatedPreflight(lists, registry)),
		vars: config.vars,
		defaults,
	};
};
