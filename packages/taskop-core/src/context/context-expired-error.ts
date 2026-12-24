import { TaskopError } from 'taskop-shell/errors';

import type { CoreThrownErrorDetails } from '../shared/index.ts';

import type { AnyContext } from './context.types.ts';

type ExpiredContext = CoreThrownErrorDetails['core.context.expired'];

const describeContext = (ctx: AnyContext): ExpiredContext => {
	switch (ctx.kind) {
		case 'run':
			return { kind: 'run', hostName: undefined, taskId: undefined, actionName: undefined };
		case 'preflight':
			return { kind: 'preflight', hostName: ctx.host.name, taskId: undefined, actionName: undefined };
		case 'task':
			return { kind: 'task', hostName: ctx.host.name, taskId: ctx.taskId, actionName: undefined };
		case 'deferred':
			return { kind: 'deferred', hostName: ctx.host.name, taskId: undefined, actionName: ctx.actionName };
	}
};

/** `ctx` used after its task, check or action ended: a context must not be kept beyond them. */
export class ContextExpiredError extends TaskopError<'core.context.expired', ExpiredContext> {
	public constructor(ctx: AnyContext) {
		super('core.context.expired', describeContext(ctx));
	}
}

// Kept out of the error itself: user code that catches it gets no way back to the expired context.
// Only the reason `ctx.signal` aborts with is here: a call made after the end is a bug of user code, not abandoned work.
const stopReasons = new WeakMap<ContextExpiredError, AnyContext>();

// The reason `ctx.signal` aborts with when its context ends.
export const createStopReason = (ctx: AnyContext): ContextExpiredError => {
	const reason = new ContextExpiredError(ctx);

	stopReasons.set(reason, ctx);

	return reason;
};

// Which run an abandoned rejection belongs to: through the context, its services and their `AbandonedWork`.
export const stoppedContextOf = (error: ContextExpiredError): AnyContext | undefined => stopReasons.get(error);
