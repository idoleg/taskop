import { describe, expect, it } from 'vitest';

import { findDependencyCycles } from './find-dependency-cycles.ts';

describe('findDependencyCycles', () => {
	it('returns nothing for an acyclic graph', () => {
		const dependencies = new Map([
			['a', []],
			['b', ['a']],
			['c', ['a', 'b']],
		]);

		expect(findDependencyCycles(dependencies)).toEqual([]);
	});

	it('finds a self-dependency', () => {
		expect(findDependencyCycles(new Map([['a', ['a']]]))).toEqual([['a', 'a']]);
	});

	it('finds a cycle once even if several tasks lead into it', () => {
		const dependencies = new Map([
			['x', ['a']],
			['y', ['a']],
			['a', ['b']],
			['b', ['a']],
		]);

		expect(findDependencyCycles(dependencies)).toEqual([['a', 'b', 'a']]);
	});

	it('finds independent cycles', () => {
		const dependencies = new Map([
			['a', ['b']],
			['b', ['a']],
			['c', ['d']],
			['d', ['e']],
			['e', ['c']],
		]);

		expect(findDependencyCycles(dependencies)).toEqual([
			['a', 'b', 'a'],
			['c', 'd', 'e', 'c'],
		]);
	});
});
