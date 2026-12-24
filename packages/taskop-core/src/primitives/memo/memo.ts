import { assertContextActive, assertHostContext } from '../../context/index.ts';

import type { AnyContext, HostContext } from '../../context/index.ts';
import type { MemoStore } from '../../services/index.ts';
import { definePrimitive } from '../define-primitive.ts';

// The store outlives the context; this view of it stops working when its context ends.
const activeView = (ctx: AnyContext, store: MemoStore): MemoStore => {
	const whileActive = <Result>(call: () => Result): Result => {
		assertContextActive(ctx);

		return call();
	};

	return {
		has: (key) => whileActive(() => store.has(key)),
		get: <Value>(key: unknown) => whileActive(() => store.get<Value>(key)),
		set: <Value>(key: unknown, value: Value) => whileActive(() => store.set(key, value)),
		getOrSet: <Value>(key: unknown, create: () => Value) => whileActive(() => store.getOrSet(key, create)),
		delete: (key) => whileActive(() => store.delete(key)),
	};
};

// Key-value storage for the whole run, e.g. a cache of secrets loaded once.
export const runMemo = definePrimitive((ctx: AnyContext, services): MemoStore => activeView(ctx, services.runMemo));

// Key-value storage for one host for the whole run: shared by its preflight, tasks and deferred actions,
// e.g. "`apt-get update` already ran on this host" or the facts.
export const hostMemo = definePrimitive((ctx: HostContext, services): MemoStore => {
	assertHostContext(ctx, 'hostMemo');

	return activeView(ctx, services.hostMemo);
});
