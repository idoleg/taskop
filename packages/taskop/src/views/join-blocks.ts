/** Joins a query's blocks, one per item, with an empty line between them: a query shows data, not a run. */
export const joinBlocks = <Item>(items: readonly Item[], formatBlock: (item: Item) => string[]): string[] =>
	items.flatMap((item, index) => {
		const block = formatBlock(item);

		if (index === 0) {
			return block;
		}

		return ['', ...block];
	});
