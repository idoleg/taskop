export const findDependencyCycles = (dependencies: ReadonlyMap<string, readonly string[]>): string[][] => {
	const visited = new Set<string>();
	const cycles: string[][] = [];

	const visit = (id: string, path: readonly string[]): void => {
		const cycleStart = path.indexOf(id);

		if (cycleStart !== -1) {
			cycles.push([...path.slice(cycleStart), id]);

			return;
		}

		if (visited.has(id)) {
			return;
		}

		(dependencies.get(id) ?? []).forEach((dependencyId) => visit(dependencyId, [...path, id]));
		visited.add(id);
	};

	[...dependencies.keys()].forEach((id) => visit(id, []));

	return cycles;
};
