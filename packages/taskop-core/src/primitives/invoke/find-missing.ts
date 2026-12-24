import type { MemoStore } from '../../services/index.ts';

const cacheKey = (name: string): string => `taskop-core:program:${name}`;

// `ask` runs the command on the host: `invoke` needs this cache too, so the file can't depend on it.
// One command for every name not checked on this host yet.
export const findMissing = async (
	memo: MemoStore,
	names: readonly string[],
	ask: (names: readonly string[]) => Promise<readonly string[]>,
): Promise<string[]> => {
	const unknown = [...new Set(names)].filter((name) => !memo.has(cacheKey(name)));

	if (unknown.length > 0) {
		const missing = new Set(await ask(unknown));

		unknown.forEach((name) => memo.set(cacheKey(name), !missing.has(name)));
	}

	return names.filter((name) => memo.get<boolean>(cacheKey(name)) === false);
};
