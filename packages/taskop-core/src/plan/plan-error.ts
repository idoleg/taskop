import { TaskopError } from 'taskop-shell/errors';

import type { CoreIssue } from '../shared/index.ts';

/** A plan with errors can't run: every error of the plan, each a coded text. */
export class PlanError extends TaskopError<'core.plan.rejected', { readonly errors: readonly CoreIssue[] }> {
	readonly errors: readonly CoreIssue[];

	public constructor(errors: readonly CoreIssue[]) {
		super('core.plan.rejected', { errors });
		this.errors = errors;
	}
}
