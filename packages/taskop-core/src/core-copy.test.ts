import { describe, expect, it } from 'vitest';

import { DuplicateCoreError, registerCoreCopy } from './core-copy.ts';

const first = { path: '/app/node_modules/taskop-core/dist', version: '0.1.0' };
const second = { path: '/app/packages/taskop-core/dist', version: '0.2.0' };

describe('registerCoreCopy', () => {
	it('the same copy registers any number of times', () => {
		const holder = {};

		registerCoreCopy(holder, first);

		expect(() => registerCoreCopy(holder, first)).not.toThrow();
	});

	it('another path is an error with both copies and a hint', () => {
		const holder = {};

		registerCoreCopy(holder, first);

		const register = (): void => registerCoreCopy(holder, second);

		expect(register).toThrow(DuplicateCoreError);
		expect(register).toThrow(expect.objectContaining({
			code: 'core.core-copy.duplicate',
			details: { firstPath: first.path, firstVersion: '0.1.0', secondPath: second.path, secondVersion: '0.2.0' },
		}));
	});

	it('the first copy stays registered after the error', () => {
		const holder = {};

		registerCoreCopy(holder, first);

		expect(() => registerCoreCopy(holder, second)).toThrow(DuplicateCoreError);
		expect(() => registerCoreCopy(holder, first)).not.toThrow();
	});
});
