import { bindContext, createHostServices, createPreflightContext, expireContext } from '../../context/index.ts';
import { mapSequential, serializeError } from '../../shared/index.ts';

import type { PreflightCheck } from '../../config/index.ts';
import type { PlannedPreflightCheck } from '../../plan/index.ts';
import { contextBinding, contextVars } from '../session/index.ts';
import type { ConnectedHost, RunSession } from '../session/index.ts';

const runCheck = async (
	session: RunSession,
	checkName: string,
	hostName: string | undefined,
	run: () => Promise<void>,
): Promise<boolean> => {
	const { bus, clock } = session;
	const startedAt = clock.monotonic();

	bus.emit({ type: 'preflight.started', checkName, hostName });

	try {
		await run();
		bus.emit({ type: 'preflight.finished', checkName, hostName, ok: true, durationMs: clock.monotonic() - startedAt });

		return true;
	} catch (error) {
		bus.emit({
			type: 'preflight.finished',
			checkName,
			hostName,
			ok: false,
			error: serializeError(error),
			durationMs: clock.monotonic() - startedAt,
		});

		return false;
	}
};

const runOnHost = async (session: RunSession, check: PreflightCheck, connected: ConnectedHost): Promise<void> => {
	const { host, resources } = connected;
	const declared = connected.declared.checks.get(check.name) ?? {};
	const ctx = bindContext(
		createPreflightContext(session.runData, contextBinding(connected, contextVars(session, connected, declared))),
		createHostServices(session.run, resources, { hostName: host.name }),
	);

	try {
		await check.host?.(ctx, declared);
	} finally {
		expireContext(ctx);
	}
};

const runPlannedCheck = async (
	session: RunSession,
	planned: PlannedPreflightCheck,
	connected: ReadonlyMap<string, ConnectedHost>,
): Promise<boolean[]> => {
	const check = session.config.preflight.find((item) => item.check.name === planned.name)?.check;

	if (!check) {
		return [];
	}

	const once = planned.runsOnce && check.run
		? [await runCheck(session, check.name, undefined, async () => check.run?.(session.runContext))]
		: [];
	// hosts that failed to connect are already reported by `host.failed`
	const hosts = planned.hostNames.flatMap((hostName) => connected.get(hostName) ?? []);
	const perHost = await mapSequential(hosts, async (connectedHost) => (
		runCheck(session, check.name, connectedHost.host.name, async () => runOnHost(session, check, connectedHost))
	));

	return [...once, ...perHost];
};

// Every check runs even after a failure, so all problems are shown at once; `true` — every check passed.
export const runPreflight = async (session: RunSession, connected: ReadonlyMap<string, ConnectedHost>): Promise<boolean> => {
	const results = await mapSequential(session.plan.preflight, async (planned) => runPlannedCheck(session, planned, connected));

	return results.flat().every(Boolean);
};
