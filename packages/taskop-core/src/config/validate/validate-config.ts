import type { ValidatedConfig } from '../config.types.ts';
import type { Config } from '../define/index.ts';

import { buildValidatedConfig } from './build-validated-config.ts';
import { collectIssues } from './collect-issues.ts';
import { ConfigValidationError } from './config-validation-error.ts';
import { normalizeConfig } from './normalize-config.ts';

/** Checks the config and resolves it for the plan; throws `ConfigValidationError` with every issue at once. */
export const validateConfig = (config: Config): ValidatedConfig => {
	const normalized = normalizeConfig(config);
	const issues = collectIssues(normalized);

	if (issues.length > 0) {
		throw new ConfigValidationError(issues);
	}

	return buildValidatedConfig(normalized);
};
