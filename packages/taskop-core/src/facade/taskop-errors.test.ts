import { describe, expect, it } from 'vitest';

import { ConfigLoadError } from '../config/load/config-load-error.ts';
import { ConfigValidationError } from '../config/validate/config-validation-error.ts';
import { PlanError } from '../plan/plan-error.ts';
import { CoreError } from '../shared/index.ts';

import { deserializeTaskopError, HostFilterError, serializeTaskopError, TaskopUnsupportedError } from './taskop-errors.ts';

// structuredClone stands for `postMessage`: the error is rebuilt from data on the other side
const acrossBoundary = (error: unknown): Error => deserializeTaskopError(structuredClone(serializeTaskopError(error)));

describe('taskop errors', () => {
	const emptyGroup = { code: 'core.config.empty-group', params: { group: 'staging' } } as const;
	const emptyPlan = { code: 'core.plan.empty', params: {} } as const;
	const unknownHost = { code: 'core.plan.unknown-host', params: { name: 'nope' } } as const;

	it.each([
		['ConfigLoadError', new ConfigLoadError('core.config.not-found', { path: 'taskop.config.ts' }), ConfigLoadError],
		['ConfigValidationError', new ConfigValidationError([emptyGroup]), ConfigValidationError],
		['PlanError', new PlanError([emptyPlan]), PlanError],
		['HostFilterError', new HostFilterError([unknownHost]), HostFilterError],
		['TaskopUnsupportedError', new TaskopUnsupportedError('core.facade.reload-unsupported'), TaskopUnsupportedError],
	])('%s comes back as its class with the same code and details', (name, error, errorClass) => {
		const rebuilt = acrossBoundary(error);

		expect(rebuilt).toBeInstanceOf(errorClass);
		expect(rebuilt).toMatchObject({ name, message: error.message, code: error.code, details: error.details });
	});

	it('keeps the fields of the classes', () => {
		expect((acrossBoundary(new ConfigValidationError([emptyGroup, emptyPlan])) as ConfigValidationError).issues)
			.toEqual([emptyGroup, emptyPlan]);
		expect((acrossBoundary(new PlanError([emptyPlan])) as PlanError).errors).toEqual([emptyPlan]);
	});

	it('another coded error comes back as Error with its code and details', () => {
		const rebuilt = acrossBoundary(new CoreError('core.duration.invalid', { value: 'soon' }));

		expect(rebuilt).toMatchObject({ name: 'CoreError', code: 'core.duration.invalid', details: { value: 'soon' } });
	});

	it('any other error comes back as Error with its name', () => {
		const error = new TypeError('boom');
		const rebuilt = acrossBoundary(error);

		expect(rebuilt).toBeInstanceOf(Error);
		expect(rebuilt.name).toBe('TypeError');
		expect(rebuilt.message).toBe('boom');
	});

	it('a thrown value that is not an Error', () => {
		expect(serializeTaskopError('boom')).toEqual({ name: 'Error', message: 'boom' });
	});
});
