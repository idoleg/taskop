import { bindContext, createRunContext, createRunServices, expireContext } from '../../context/index.ts';
import { serializeError } from '../../shared/index.ts';

import type { VarsDefinition } from '../../config/index.ts';
import type { HostVarsContext, RunContext, VarsContext, VarsRecord } from '../../context/index.ts';
import type { RunSetup } from '../session/index.ts';

// shown like a preflight check: it is the first thing of the run that may fail
export const RunVarsCheckName = 'vars';

// Functions are called even for a var that `--var` replaces: their results are not typed, so nothing tells they are unused.
export async function resolveVars(definition: VarsDefinition<HostVarsContext>, ctx: HostVarsContext): Promise<VarsRecord>;
export async function resolveVars(
	definition: VarsDefinition<RunContext> | VarsDefinition<VarsContext>,
	ctx: RunContext,
): Promise<VarsRecord>;
export async function resolveVars(
	definition: VarsDefinition<HostVarsContext> | VarsDefinition<RunContext> | VarsDefinition<VarsContext>,
	ctx: RunContext,
): Promise<VarsRecord> {
	const entries = await Promise.all(Object.entries(definition).map(async ([key, value]) => (
		[key, typeof value === 'function' ? await (value as (ctx: RunContext) => unknown)(ctx) : value] as const
	)));

	return Object.freeze(Object.fromEntries(entries));
}

// Once per run, before connecting: host connections and host vars may read the config ones, with `--var` over them.
// Functions of the config vars get a context without vars: they are being resolved. `undefined` — the run can't go on.
export const resolveRunVars = async (setup: RunSetup): Promise<VarsRecord | undefined> => {
	const { bus, clock, config, mode } = setup;

	if (config.vars === undefined) {
		return Object.freeze({ ...mode.vars });
	}

	const startedAt = clock.monotonic();
	const ctx = bindContext(createRunContext(setup.runData, {}), createRunServices(setup.run));

	bus.emit({ type: 'preflight.started', checkName: RunVarsCheckName });

	try {
		const configVars = await resolveVars(config.vars, ctx);

		bus.emit({ type: 'preflight.finished', checkName: RunVarsCheckName, ok: true, durationMs: clock.monotonic() - startedAt });

		return Object.freeze({ ...configVars, ...mode.vars });
	} catch (error) {
		bus.emit({
			type: 'preflight.finished',
			checkName: RunVarsCheckName,
			ok: false,
			error: serializeError(error),
			durationMs: clock.monotonic() - startedAt,
		});

		return undefined;
	} finally {
		expireContext(ctx);
	}
};
