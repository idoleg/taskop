import { LocalHostName } from '../config/index.ts';
import type { ValidatedConfig } from '../config/index.ts';
import type { CoreIssue } from '../shared/index.ts';

// `--hosts` names hosts and groups (including `all`); unknown names are errors, not an empty selection.
export interface HostFilter {
	// `undefined` — `--hosts` is not given
	readonly hostNames?: ReadonlySet<string>;
	readonly errors: readonly CoreIssue[];
}

export const resolveHostFilter = (config: ValidatedConfig, names: readonly string[] | undefined): HostFilter => {
	if (names === undefined || names.length === 0) {
		return { errors: [] };
	}

	const hostNames = new Set<string>();
	const errors: CoreIssue[] = [];

	names.forEach((name) => {
		const host = config.hosts.find((item) => item.name === name);
		const group = config.groups.find((item) => item.name === name);

		if (host) {
			hostNames.add(host.name);
		} else if (group) {
			group.hostNames.forEach((hostName) => hostNames.add(hostName));
		} else if (name === LocalHostName) {
			errors.push({ code: 'core.plan.local-host-unused', params: {} });
		} else {
			errors.push({ code: 'core.plan.unknown-host', params: { name } });
		}
	});

	return { hostNames, errors };
};
