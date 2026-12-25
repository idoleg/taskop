import { describe, expect, expectTypeOf, it } from 'vitest';

import { rawShell } from '../shell/index.ts';
import type { NotAnArgument } from '../shell/index.ts';

import type { CommandOutput } from './command.types.ts';
import { defineCommand } from './define-command.ts';

const output: CommandOutput = { stdout: 'text', stderr: '', exitCode: 0 };

describe('defineCommand', () => {
	it('fills in the defaults', () => {
		const command = defineCommand({ name: 'hostname', readOnly: true, build: () => rawShell`hostname` });

		expect(command).toMatchObject({
			programs: [],
			exitCodes: [0],
			quiet: false,
			secretStdout: false,
			signature: 'hostname',
		});
	});

	it('without `parse` the result is the output of the command', () => {
		const command = defineCommand({ name: 'hostname', readOnly: true, build: () => rawShell`hostname` });

		expect(command.parse(output)).toBe(output);
		expectTypeOf(command.parse(output)).toEqualTypeOf<CommandOutput>();
	});

	it('takes `Args` from `build` and `Result` from `parse`', () => {
		const command = defineCommand({
			name: 'df',
			readOnly: true,
			build: (paths: readonly string[]) => rawShell`df -- ${paths}`,
			parse: ({ stdout }, paths) => ({ stdout, count: paths.length }),
		});

		expectTypeOf(command.build).parameter(0).toEqualTypeOf<readonly string[]>();
		expect(command.parse(output, ['/'])).toEqual({ stdout: 'text', count: 1 });
		expectTypeOf(command.parse(output, ['/'])).toEqualTypeOf<{ stdout: string; count: number }>();
	});

	it('keeps `readOnly` as a literal: the context of `invoke` depends on it', () => {
		const reading = defineCommand({ name: 'hostname', readOnly: true, build: () => rawShell`hostname` });
		const changing = defineCommand({ name: 'reboot', readOnly: false, build: () => rawShell`reboot` });

		expectTypeOf(reading.readOnly).toEqualTypeOf<true>();
		expectTypeOf(changing.readOnly).toEqualTypeOf<false>();
	});

	it('`build` cannot put a labelled value into a command', () => {
		const login = defineCommand({ name: 'login', readOnly: false, build: (token: string) => rawShell`login ${token}` });

		expect(login.build('abc').text).toBe('login abc');
		defineCommand({
			name: 'login',
			readOnly: false,
			// @ts-expect-error a value with `NotAnArgument` is not an argument
			build: (token: string & NotAnArgument) => rawShell`login ${token}`,
		});
	});
});
