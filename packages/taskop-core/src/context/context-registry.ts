import { CoreError } from '../shared/index.ts';

import { ContextExpiredError, createStopReason } from './context-expired-error.ts';
import type { AnyContext, HostContext } from './context.types.ts';
import type { HostServices, RunServices } from './services.types.ts';

interface Registration {
	readonly services: HostServices | RunServices;
	active: boolean;
}

// Services are not stored in `ctx`: only primitives reach them through `getServices`, which is not exported.
const registry = new WeakMap<AnyContext, Registration>();

// Apart from `registry`: a context gets its signal when it is created, before it is bound to services.
const contextAborts = new WeakMap<AnyContext, AbortController>();

export const isHostContext = (ctx: AnyContext): ctx is HostContext => ctx.kind !== 'run';

// Types already forbid it; this guards JS callers, which would otherwise fail later on missing host services.
export const assertHostContext = (ctx: AnyContext, functionName: string): void => {
	if (!isHostContext(ctx)) {
		throw new CoreError('core.context.not-host', { functionName });
	}
};

export const bindContext = <Context extends AnyContext>(
	ctx: Context,
	services: Context extends HostContext ? HostServices : RunServices,
): Context => {
	registry.set(ctx, { services, active: true });

	return ctx;
};

/** Creates a host context with its own signal: aborted with the run, or when `expireContext` ends the context. */
export const createContextSignal = <Context extends HostContext>(
	runSignal: AbortSignal,
	create: (signal: AbortSignal) => Context,
): Context => {
	const controller = new AbortController();
	const ctx = create(AbortSignal.any([runSignal, controller.signal]));

	contextAborts.set(ctx, controller);

	return ctx;
};

// Inactive first: whatever reacts to the abort and touches `ctx` gets `ContextExpiredError`, as any later call does.
export const expireContext = (ctx: AnyContext): void => {
	const registration = registry.get(ctx);
	const controller = contextAborts.get(ctx);

	if (registration) {
		registration.active = false;
	}

	if (controller) {
		controller.abort(createStopReason(ctx));
	}
};

const getRegistration = (ctx: AnyContext): Registration => {
	const registration = registry.get(ctx);

	if (!registration) {
		throw new CoreError('core.context.unbound', {});
	}

	return registration;
};

// Also for an expired context: what its abandoned work is reported to.
export const registeredServices = (ctx: AnyContext): HostServices | RunServices | undefined => registry.get(ctx)?.services;

export const assertContextActive = (ctx: AnyContext): void => {
	if (!getRegistration(ctx).active) {
		throw new ContextExpiredError(ctx);
	}
};

export const getServices = (ctx: AnyContext): RunServices => {
	assertContextActive(ctx);

	return getRegistration(ctx).services;
};

const hasHostServices = (services: HostServices | RunServices): services is HostServices => 'transport' in services;

export const getHostServices = (ctx: HostContext): HostServices => {
	assertContextActive(ctx);

	const { services } = getRegistration(ctx);

	if (!hasHostServices(services)) {
		throw new CoreError('core.context.no-host-services', { kind: ctx.kind });
	}

	return services;
};
