export type ConcurrencyLimit = <Result>(run: () => Promise<Result>) => Promise<Result>;

/**
 * Runs at most `limit` of the given functions at once, the rest wait in the order they came.
 * A freed slot goes straight to the next waiting one, so a newcomer can't take it in between.
 */
export const limitConcurrency = (limit: number): ConcurrencyLimit => {
	let running = 0;
	const waiting: (() => void)[] = [];

	const acquire = async (): Promise<void> => {
		if (running < limit) {
			running += 1;

			return;
		}

		await new Promise<void>((resolve) => {
			waiting.push(resolve);
		});
	};

	const release = (): void => {
		const next = waiting.shift();

		if (next) {
			next();
		} else {
			running -= 1;
		}
	};

	return async (run) => {
		await acquire();

		try {
			return await run();
		} finally {
			release();
		}
	};
};
