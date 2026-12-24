export interface MemoStore {
	has: (key: unknown) => boolean;
	get: <Value>(key: unknown) => Value | undefined;
	set: <Value>(key: unknown, value: Value) => Value;
	// a stored promise is shared by concurrent callers, so the value is created once; a rejected one is
	// forgotten, so the next call retries instead of getting the same error for the rest of the run
	getOrSet: <Value>(key: unknown, create: () => Value) => Value;
	delete: (key: unknown) => void;
}

// Keys are usually objects (a secrets source, a deferred action), so a symbol or a string is not required.
export const createMemoStore = (): MemoStore => {
	const values = new Map<unknown, unknown>();

	const set = <Value>(key: unknown, value: Value): Value => {
		values.set(key, value);

		return value;
	};

	const getOrSet = <Value>(key: unknown, create: () => Value): Value => {
		if (values.has(key)) {
			return values.get(key) as Value;
		}

		const value = set(key, create());

		if (value instanceof Promise) {
			value.catch(() => {
				// another value may have been set for the key meanwhile
				if (values.get(key) === value) {
					values.delete(key);
				}
			});
		}

		return value;
	};

	return {
		has: (key) => values.has(key),
		get: <Value>(key: unknown) => values.get(key) as Value | undefined,
		set,
		getOrSet,
		delete: (key): void => {
			values.delete(key);
		},
	};
};
