import { assertContextActive } from './context-registry.ts';
import type { AnyContext, ChangeContext } from './context.types.ts';

export type Operation<Context extends AnyContext, Api> = (ctx: Context) => Api;

// Without properties the type stays exactly `Operation`, not `Operation & {}`.
type WithProperties<Target, Properties> = [keyof Properties] extends [never] ? Target : Target & Properties;

export const memoizePerContext = <Context extends AnyContext, Api>(create: (ctx: Context) => Api): Operation<Context, Api> => {
	const instances = new WeakMap<Context, Api>();

	return (ctx) => {
		assertContextActive(ctx);

		const existing = instances.get(ctx);

		if (existing !== undefined) {
			return existing;
		}

		const api = create(ctx);

		instances.set(ctx, api);

		return api;
	};
};

// The context type defaults to tasks and deferred actions; an operation for other phases annotates `ctx` explicitly.
// The API is created once per `ctx`: a second call in the same task returns the same object.
// `properties` make the operation also an object, e.g. a secrets source that is a PreflightCheck with `.key()`.
export const defineOperation = <Api, Context extends AnyContext = ChangeContext, Properties extends object = Record<never, never>>(
	factory: (ctx: Context) => Api,
	properties?: Properties,
): WithProperties<Operation<Context, Api>, Properties> => {
	type Result = WithProperties<Operation<Context, Api>, Properties>;

	const operation = memoizePerContext(factory);

	if (properties === undefined) {
		return operation as Result;
	}

	// descriptors, not assignment: `name` and `length` of a function are read-only, getters stay getters
	return Object.defineProperties(operation, Object.getOwnPropertyDescriptors(properties)) as Result;
};
