import { execFileSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

import { toScript } from '../../shell/index.ts';
import { fixture } from '../../testing.ts';

import { missingPrograms } from './missing-programs.ts';

const parse = (stdout: string): string[] => missingPrograms.parse({ stdout, stderr: '', exitCode: 0 }, []);

describe('missingPrograms', () => {
	it('prints only the missing ones, through bash', () => {
		const script = toScript(missingPrograms.build(['bash', 'surely-no-such-program-taskop']));

		expect(parse(execFileSync('bash', ['-c', script], { encoding: 'utf8' }))).toEqual(['surely-no-such-program-taskop']);
	});

	it('reads the answer of a host', () => {
		expect(parse(fixture('missing-programs/some-missing'))).toEqual(['no-such-program-taskop']);
	});

	it('nothing is missing', () => {
		expect(parse(fixture('missing-programs/none-missing'))).toEqual([]);
	});

	it('takes only names, not paths or expressions', () => {
		expect(() => missingPrograms.build(['ss; rm -rf /'])).toThrow(expect.objectContaining({
			code: 'shell.programs.invalid-names',
			details: { names: ['ss; rm -rf /'] },
		}));
		expect(() => missingPrograms.build(['/bin/sh'])).toThrow(expect.objectContaining({ code: 'shell.programs.invalid-names' }));
	});
});
