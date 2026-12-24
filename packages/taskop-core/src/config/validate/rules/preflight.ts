import { findUnregisteredReferences, toSelectorItems } from '../../select/index.ts';

import type { CoreIssue } from '../../../shared/index.ts';
import type { PreflightCheck } from '../../define/index.ts';
import type { HostRegistry } from '../../select/index.ts';
import { findDuplicates } from '../validate-name.ts';
import type { PreflightCheckLists, PreflightEntry } from '../validate.types.ts';

interface RepeatedCheck {
	readonly moduleName: string | undefined;
	readonly name: string;
}

const findRepeatedInLists = (entries: readonly PreflightEntry[]): RepeatedCheck[] =>
	[...Map.groupBy(entries, (entry) => entry.moduleName)]
		.flatMap(([moduleName, listed]) =>
			findDuplicates(listed.map((entry) => entry.check.name))
				.map((name) => ({ moduleName, name })));

const isInConfigAndModule = (moduleNames: readonly (string | undefined)[]): boolean =>
	moduleNames.includes(undefined) && moduleNames.some((moduleName) => moduleName !== undefined);

const validatePreflightCheck = (check: PreflightCheck, registry: HostRegistry): CoreIssue[] => {
	const issues: CoreIssue[] = [];

	if (!check.run && !check.host) {
		issues.push({ code: 'core.config.preflight-without-run', params: { check: check.name } });
	}

	if (check.hosts !== undefined && toSelectorItems(check.hosts).length === 0) {
		issues.push({ code: 'core.config.empty-hosts', params: { ownerKind: 'preflight', owner: check.name } });
	}

	issues.push(...findUnregisteredReferences(check.hosts, { ownerKind: 'preflight', owner: check.name }, registry));

	return issues;
};

export const validatePreflight = (
	entries: readonly PreflightEntry[],
	checks: readonly PreflightCheckLists[],
	registry: HostRegistry,
): CoreIssue[] => {
	const issues: CoreIssue[] = [];
	const repeatedInList = findRepeatedInLists(entries);

	repeatedInList.forEach(({ moduleName, name }) => {
		issues.push({ code: 'core.config.preflight-repeated', params: { check: name, moduleName } });
	});
	// in different lists: in one, the rule above says it
	findDuplicates(checks.map(({ check }) => check.name))
		.filter((name) => !repeatedInList.some((repeated) => repeated.name === name))
		.forEach((name) => {
			issues.push({ code: 'core.config.preflight-name-clash', params: { check: name } });
		});
	checks
		.filter(({ moduleNames }) => isInConfigAndModule(moduleNames))
		.forEach(({ check }) => {
			issues.push({ code: 'core.config.preflight-in-config-and-module', params: { check: check.name } });
		});
	checks.forEach(({ check }) => {
		issues.push(...validatePreflightCheck(check, registry));
	});

	return issues;
};
