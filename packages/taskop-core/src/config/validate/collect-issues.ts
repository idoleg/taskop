import { dedupeTexts } from '../../shared/index.ts';

import type { CoreIssue } from '../../shared/index.ts';

import {
	validateDefaults,
	validateDependencies,
	validateDependencyCycles,
	validateFlows,
	validateHostsAndGroups,
	validateModules,
	validatePreflight,
	validateTaskOwnership,
} from './rules/index.ts';
import type { NormalizedConfig } from './validate.types.ts';

/** Every rule over the normalized config, in a fixed order; one mistake broken by several rules is reported once. */
export const collectIssues = (normalized: NormalizedConfig): CoreIssue[] => {
	const {
		config,
		modules,
		flowModules,
		registry,
		entries,
		entriesByTask,
		tasks,
		flows,
		preflight,
		preflightChecks,
		defaults,
	} = normalized;
	const flowContext = { registry, modules: flowModules, entriesByTask, tasks };
	const issues = [
		...validateHostsAndGroups(config, registry),
		...validateModules(modules, registry),
		...validateTaskOwnership(entriesByTask),
		...validateDependencies(entries, entriesByTask),
		...validateDependencyCycles(tasks),
		...validateFlows(flows, flowContext),
		...validatePreflight(preflight, preflightChecks, registry),
		...validateDefaults(defaults),
	];

	return dedupeTexts(issues);
};
