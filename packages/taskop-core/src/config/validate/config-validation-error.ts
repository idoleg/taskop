import { TaskopError } from 'taskop-shell/errors';

import type { CoreIssue } from '../../shared/index.ts';

/** The config breaks rules: every issue at once, each a coded text. */
export class ConfigValidationError extends TaskopError<'core.config.validation', { readonly issues: readonly CoreIssue[] }> {
	readonly issues: readonly CoreIssue[];

	public constructor(issues: readonly CoreIssue[]) {
		super('core.config.validation', { issues });
		this.issues = issues;
	}
}
