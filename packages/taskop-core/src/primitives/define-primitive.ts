import { getHostServices, getServices, isHostContext, memoizePerContext } from '../context/index.ts';
import type { AnyContext, ChangeContext, HostContext, HostServices, RunServices } from '../context/index.ts';

export type Primitive<Context extends AnyContext, Api> = (ctx: Context) => Api;

export type ServicesOf<Context extends AnyContext> = [Context] extends [HostContext] ? HostServices : RunServices;

// Throws ContextExpiredError for a finished context.
const resolveServices = <Context extends AnyContext>(ctx: Context): ServicesOf<Context> => (
	(isHostContext(ctx) ? getHostServices(ctx) : getServices(ctx)) as ServicesOf<Context>
);

// Not exported from the package: only primitives see the services.
// For `ctx` → API primitives (`log(ctx).info(…)`): the API is memoized per `ctx`, like in `defineOperation`.
// The API may be kept in a variable and called after the task, so its methods call `assertContextActive` themselves.
export const definePrimitive = <Api, Context extends AnyContext = ChangeContext>(
	factory: (ctx: Context, services: ServicesOf<Context>) => Api,
): Primitive<Context, Api> => memoizePerContext((ctx) => factory(ctx, resolveServices(ctx)));

// Not exported from the package. For actions with arguments (`ensure(ctx, options)`, `defer(ctx, action)`):
// every call runs, nothing is memoized — caching by arguments would skip actions.
export const definePrimitiveFunction = <Context extends AnyContext, Args extends unknown[], Result>(
	implementation: (ctx: Context, services: ServicesOf<Context>, ...args: Args) => Result,
): ((ctx: Context, ...args: Args) => Result) => (ctx, ...args) => implementation(ctx, resolveServices(ctx), ...args);
