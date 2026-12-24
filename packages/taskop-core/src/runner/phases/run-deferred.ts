import { bindContext, createDeferredActionContext, createHostServices, expireContext } from '../../context/index.ts';
import { maxStatus } from '../../execution/index.ts';
import { mapSequential, serializeError } from '../../shared/index.ts';

import type { DeferredRequest } from '../../context/index.ts';
import type { StepStatus } from '../../execution/index.ts';
import { contextBinding, contextVars } from '../session/index.ts';
import type { ConnectedHost, Outcome, RunSession } from '../session/index.ts';

export interface DeferredOptions {
	// a task on the host failed: actions run only with `--force-deferred`
	readonly hostFailed: boolean;
}

const finish = (session: RunSession, hostName: string, actionName: string, status: StepStatus, startedAt: number): void => {
	session.bus.emit({
		type: 'deferred.finished',
		hostName,
		actionName,
		status,
		durationMs: session.clock.monotonic() - startedAt,
	});
};

const runAction = async (session: RunSession, connected: ConnectedHost, request: DeferredRequest): Promise<Outcome> => {
	const { host, resources } = connected;
	const actionName = request.action.name;
	const startedAt = session.clock.monotonic();

	session.bus.emit({ type: 'deferred.started', hostName: host.name, actionName });

	// in `--check` nothing was really changed, so there is nothing to restart
	if (session.mode.check) {
		finish(session, host.name, actionName, 'would-change', startedAt);

		return { status: 'would-change' };
	}

	const ctx = bindContext(
		createDeferredActionContext(session.runData, contextBinding(connected, contextVars(session, connected)), actionName),
		createHostServices(session.run, resources, { hostName: host.name, actionName }),
	);
	const collectSteps = session.steps.track({ hostName: host.name, actionName });

	try {
		await request.action.run(ctx, request.payloads);

		const status = maxStatus(collectSteps());

		finish(session, host.name, actionName, status, startedAt);

		return { status };
	} catch (error) {
		collectSteps();
		finish(session, host.name, actionName, 'failed', startedAt);

		return { status: 'failed', error: serializeError(error) };
	} finally {
		expireContext(ctx);
	}
};

// At the end of the work with the host, once per action, in the order of the first `defer`.
export const runDeferred = async (
	session: RunSession,
	connected: ConnectedHost,
	{ hostFailed }: DeferredOptions,
): Promise<Outcome[]> =>
	mapSequential(connected.resources.deferred.requests(), async (request, done) => {
		const blocked = (hostFailed && !session.mode.forceDeferred)
			|| done.some((outcome) => outcome.status === 'failed')
			|| session.signal.aborted;

		if (blocked) {
			finish(session, connected.host.name, request.action.name, 'skipped', session.clock.monotonic());

			return { status: 'skipped' };
		}

		return runAction(session, connected, request);
	});
