// One after another, in order: the next item starts only when the previous one is done. `done` — results so far,
// e.g. to skip the rest of the tasks of a host after a failure.
export const mapSequential = async <Item, Result>(
	items: readonly Item[],
	map: (item: Item, done: readonly Result[]) => Promise<Result>,
): Promise<Result[]> =>
	items.reduce<Promise<Result[]>>(async (previous, item) => {
		const done = await previous;

		return [...done, await map(item, done)];
	}, Promise.resolve([]));
