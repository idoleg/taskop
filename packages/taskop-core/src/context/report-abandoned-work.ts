import { findStopReason } from './abandoned-work.ts';
import { stoppedContextOf } from './context-expired-error.ts';
import { registeredServices } from './context-registry.ts';

/**
 * A rejection nobody handled (`unhandledRejection`): `true` when it was work abandoned by a context of a run, which then
 * reports it as a warning of that run (once; quietly after the run). For promises of user code the core never saw:
 * `sleep` of `node:timers/promises`, `fetch` with `ctx.signal`, an async function of the task left without `await`.
 */
export const reportAbandonedWork = (reason: unknown): boolean => {
	const stopReason = findStopReason(reason);

	if (!stopReason) {
		return false;
	}

	const ctx = stoppedContextOf(stopReason);

	if (!ctx) {
		return false;
	}

	const services = registeredServices(ctx);

	if (!services) {
		return false;
	}

	return services.abandonedWork.report(reason);
};
