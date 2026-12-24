import type { CoreIssue } from '../../../shared/index.ts';
import type { ConfigDefaults } from '../../define/index.ts';
import { validateDuration } from '../validate-duration.ts';

export const validateDefaults = (defaults: ConfigDefaults): CoreIssue[] => {
	const issues: CoreIssue[] = [];

	// parallel hosts: disabled until implemented
	// if (!Number.isInteger(defaults.parallel) || defaults.parallel < 1) {
	// 	issues.push({ code: 'core.config.defaults-parallel', params: {} });
	// }

	if (defaults.slowThresholdMs < 0) {
		issues.push({ code: 'core.config.defaults-slow-threshold', params: {} });
	}

	if (!defaults.logDirectory) {
		issues.push({ code: 'core.config.defaults-log-directory', params: {} });
	}

	issues.push(...validateDuration(defaults.keepConnections, 'defaults.keepConnections'));

	// `ControlPersist=0` keeps a master forever
	if (defaults.keepConnections !== undefined && Number.parseFloat(String(defaults.keepConnections)) === 0) {
		issues.push({ code: 'core.config.defaults-keep-connections', params: {} });
	}

	return issues;
};
