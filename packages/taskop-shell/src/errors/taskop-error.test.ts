import { describe, expect, it } from 'vitest';

import { OutputFormatError } from '../output/index.ts';

import { errorText, isCodedText, TaskopError } from './taskop-error.ts';

class SampleError extends TaskopError<'sample.failed', { readonly path: string }> {
	public constructor(path: string, options?: ErrorOptions) {
		super('sample.failed', { path }, options);
	}
}

describe('TaskopError', () => {
	it('keeps the code as the message, the details and the name of the class', () => {
		const error = new SampleError('/srv');

		expect(error).toBeInstanceOf(Error);
		expect(error).toMatchObject({ name: 'SampleError', message: 'sample.failed', code: 'sample.failed', details: { path: '/srv' } });
	});

	it('keeps the cause', () => {
		const cause = new Error('raw');

		expect(new SampleError('/srv', { cause }).cause).toBe(cause);
	});

	it('a class of the package is an TaskopError', () => {
		expect(new OutputFormatError('shell.output.no-sha256', {})).toBeInstanceOf(TaskopError);
	});
});

describe('errorText', () => {
	it('a coded error is its code and details, any other — its message', () => {
		expect(errorText(new SampleError('/srv'))).toEqual({ code: 'sample.failed', params: { path: '/srv' } });
		expect(errorText(new Error('boom'))).toBe('boom');
		expect(errorText('boom')).toBe('boom');
	});
});

describe('isCodedText', () => {
	it('an object with a string code', () => {
		expect(isCodedText({ code: 'core.reboot.kernel' })).toBe(true);
		expect(isCodedText('core.reboot.kernel')).toBe(false);
		expect(isCodedText({ code: 1 })).toBe(false);
		expect(isCodedText(null)).toBe(false);
	});
});
