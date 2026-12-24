import { defineCommand, missingPrograms, OutputFormatError, parseKeyValue, rawShell } from 'taskop-shell';
import type { NotAnArgument } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { CommandFailedError, SecretArgumentError } from '../../execution/index.ts';
import { createTestContext } from '../../runner/testing/context.fake.ts';
import { createFakeTransport } from '../../services/transport/transport.fake.ts';

import type { ContextByKind } from '../../runner/testing/context.fake.ts';
import { maskSecret } from '../secrets/index.ts';

import { invoke } from './invoke.ts';
import type { InvokeOutcome } from './invoke.types.ts';
import { MissingProgramsError } from './programs-errors.ts';

const unitState = defineCommand({
	name: 'systemctl show',
	readOnly: true,
	quiet: true,
	build: (unit: string) => rawShell`systemctl show -- ${unit}`,
	parse: ({ stdout }) => parseKeyValue(stdout).get('ActiveState'),
});

const restartUnit = defineCommand({
	name: 'systemctl restart',
	readOnly: false,
	build: (unit: string) => rawShell`systemctl restart -- ${unit}`,
	parse: ({ stdout }) => stdout.length,
});

const certificate = defineCommand({
	name: 'openssl x509',
	readOnly: true,
	programs: ['openssl'],
	build: () => rawShell`openssl x509`,
});

const grepCount = defineCommand({
	name: 'grep',
	readOnly: true,
	exitCodes: [0, 1],
	build: () => rawShell`grep -c value file`,
	parse: ({ exitCode }) => exitCode === 0,
});

describe('invoke', () => {
	describe('a reading command', () => {
		it('gives the parsed answer, with the name, `readOnly` and `quiet` in the events', async () => {
			const transport = createFakeTransport().on(matches(unitState), { stdout: 'ActiveState=active\n' });
			const { ctx, events } = createTestContext({ transport });

			expect(await invoke(ctx, unitState, 'docker')).toBe('active');

			expect(events.find((event) => event.type === 'command.started')).toMatchObject({
				name: 'systemctl show',
				command: 'systemctl show -- docker',
				readOnly: true,
			});
		});

		it('`quiet` of the call wins over the one of the command', async () => {
			const transport = createFakeTransport().on(matches(unitState), { stdout: 'ActiveState=active\n' });
			const { ctx, events } = createTestContext({ transport });

			await invoke(ctx, unitState, 'docker', { quiet: false });

			expect(events.find((event) => event.type === 'command.output')).toMatchObject({ quiet: false });
		});

		it('works in preflight and in `--check`', async () => {
			const transport = createFakeTransport().on(matches(unitState), { stdout: 'ActiveState=failed\n' });
			const { ctx } = createTestContext({ transport, kind: 'preflight', mode: { check: true } });

			expect(await invoke(ctx, unitState, 'docker')).toBe('failed');
		});
	});

	describe('a changing command', () => {
		it('gives `executed: true`, the parsed answer and the status of the step', async () => {
			const transport = createFakeTransport().on(matches(restartUnit), { stdout: 'done' });
			const { ctx } = createTestContext({ transport });

			expect(await invoke(ctx, restartUnit, 'docker')).toEqual({ executed: true, result: 4, status: 'changed', changed: true });
		});

		it('`--check` skips it and `parse` is not called', async () => {
			const transport = createFakeTransport();
			const { ctx } = createTestContext({ transport, mode: { check: true } });
			const failing = defineCommand({
				name: 'failing',
				readOnly: false,
				build: () => rawShell`failing`,
				parse: (): string => {
					throw new Error('parse must not run');
				},
			});

			expect(await invoke(ctx, failing)).toEqual({ executed: false, status: 'would-change', changed: false });
			expect(transport.scripts()).toEqual([]);
		});

		it('a failure with `ignoreErrors` is not parsed', async () => {
			const transport = createFakeTransport().on(matches(restartUnit), { exitCode: 1 });
			const { ctx } = createTestContext({ transport });

			expect(await invoke(ctx, restartUnit, 'docker', { ignoreErrors: true }))
				.toEqual({ executed: false, status: 'failed', changed: false, ignored: true });
		});

		it('`creates` skips the command when the path exists', async () => {
			const transport = createFakeTransport().on('test -e /srv/.taskop', { exitCode: 0 });
			const { ctx } = createTestContext({ transport });

			expect(await invoke(ctx, restartUnit, 'docker', { creates: '/srv/.taskop' }))
				.toEqual({ executed: false, status: 'ok', changed: false });
			expect(transport.scripts().some((script) => script.includes('systemctl restart'))).toBe(false);
		});
	});

	describe('exit codes', () => {
		it('a code outside `exitCodes` is `CommandFailedError` with the name of the command', async () => {
			const transport = createFakeTransport().on(matches(unitState), { exitCode: 3, stderr: 'no such unit' });
			const { ctx } = createTestContext({ transport });
			const failure = invoke(ctx, unitState, 'docker');

			await expect(failure).rejects.toThrow(CommandFailedError);
			await expect(failure).rejects
				.toMatchObject({ code: 'core.command.failed', details: { commandName: 'systemctl show', host: 'test-host', exitCode: 3 } });
			await expect(failure).rejects.toMatchObject({ commandName: 'systemctl show', exitCode: 3 });
		});

		it('a code in `exitCodes` is an answer', async () => {
			const transport = createFakeTransport().on(matches(grepCount), { exitCode: 1 });
			const { ctx } = createTestContext({ transport });

			expect(await invoke(ctx, grepCount)).toBe(false);
		});

		it('a stopped command is a failure whatever `exitCodes` says', async () => {
			const transport = createFakeTransport().on(matches(grepCount), { exitCode: null, stopReason: 'timeout' });
			const { ctx } = createTestContext({ transport });

			await expect(invoke(ctx, grepCount)).rejects.toThrow(CommandFailedError);
		});
	});

	describe('programs', () => {
		it('are checked before the first run, once for the host', async () => {
			const transport = createFakeTransport();
			const { ctx, createContext } = createTestContext({ transport });

			await invoke(ctx, certificate);
			await invoke(createContext('task', 'next'), certificate);

			expect(transport.scripts().filter((script) => script.includes('command -v'))).toHaveLength(1);
			expect(transport.scripts().filter((script) => script === 'openssl x509')).toHaveLength(2);
		});

		it('a missing one is `MissingProgramsError` before the command', async () => {
			const transport = createFakeTransport().on('command -v', { stdout: 'openssl\n' });
			const { ctx } = createTestContext({ transport });

			await expect(invoke(ctx, certificate)).rejects.toThrow(MissingProgramsError);
			await expect(invoke(ctx, certificate)).rejects
				.toMatchObject({ details: { programs: ['openssl'], hostName: 'test-host', by: 'openssl x509' } });
			expect(transport.scripts().filter((script) => script === 'openssl x509')).toEqual([]);
		});
	});

	describe('`secretStdout`', () => {
		it('the output is in the result and not in the events', async () => {
			const readSecret = defineCommand({
				name: 'op read',
				readOnly: true,
				secretStdout: true,
				build: () => rawShell`op read`,
				parse: ({ stdout }) => stdout.trim(),
			});
			const transport = createFakeTransport().on(matches(readSecret), { stdout: 'very-secret\n' });
			const { ctx, events } = createTestContext({ transport });

			expect(await invoke(ctx, readSecret)).toBe('very-secret');
			expect(JSON.stringify(events)).not.toContain('very-secret');
		});
	});

	describe('`where: local`', () => {
		it('runs on this machine, not on the host, without the check of `programs`', async () => {
			const transport = createFakeTransport();
			const localTransport = createFakeTransport();
			const { ctx } = createTestContext({ transport, localTransport });

			await invoke(ctx, certificate, undefined, { where: 'local' });

			expect(localTransport.scripts()).toEqual(['openssl x509']);
			expect(transport.scripts()).toEqual([]);
		});
	});

	describe('secrets', () => {
		it('a secret in the text from `build` is `SecretArgumentError`, nothing runs', async () => {
			const transport = createFakeTransport();
			const { ctx } = createTestContext({ transport });
			const token: string = maskSecret(ctx, 'very-secret');

			await expect(invoke(ctx, unitState, token)).rejects.toThrow(SecretArgumentError);
			expect(transport.scripts()).toEqual([]);
		});
	});

	describe('output in another format', () => {
		it('`OutputFormatError` names the command and the host', async () => {
			const strict = defineCommand({
				name: 'df',
				readOnly: true,
				build: () => rawShell`df`,
				parse: (): string => {
					throw new OutputFormatError('shell.output.few-fields', { line: 2, columns: 6 });
				},
			});
			const { ctx } = createTestContext({ transport: createFakeTransport() });
			const failure = invoke(ctx, strict);

			await expect(failure).rejects.toThrow(OutputFormatError);
			await expect(failure).rejects.toMatchObject({
				code: 'shell.output.few-fields',
				details: { line: 2, columns: 6, command: 'df', hostName: 'test-host' },
			});
		});
	});

	describe('a command of the catalog', () => {
		it('is answered with the saved output of a host', async () => {
			const transport = createFakeTransport().on(matches(missingPrograms), { stdout: fixture('missing-programs/some-missing') });
			const { ctx } = createTestContext({ transport });

			expect(await invoke(ctx, missingPrograms, ['curl'])).toEqual(['no-such-program-taskop']);
		});

		it('without `parse` gives the output of the command', async () => {
			const listing = defineCommand({ name: 'ls', readOnly: true, build: () => rawShell`ls` });
			const transport = createFakeTransport().on(matches(listing), { stdout: 'text', stderr: 'warning' });
			const { ctx } = createTestContext({ transport });

			expect(await invoke(ctx, listing)).toEqual({ stdout: 'text', stderr: 'warning', exitCode: 0 });
		});
	});

	describe('types', () => {
		it('checks the arguments and gives the result of `parse`', () => {
			const check = async (ctx: ContextByKind['task']): Promise<void> => {
				expectTypeOf(await invoke(ctx, unitState, 'docker')).toEqualTypeOf<string | undefined>();
				expectTypeOf(await invoke(ctx, restartUnit, 'docker')).toEqualTypeOf<InvokeOutcome<number>>();

				// @ts-expect-error the argument of `build` is a string
				await invoke(ctx, unitState, 1);
				// @ts-expect-error the argument is required
				await invoke(ctx, unitState);
			};

			expect(check).toBeTypeOf('function');
		});

		it('a changing command does not work in preflight, a reading one has no `ignoreErrors`', () => {
			const check = async (ctx: ContextByKind['preflight']): Promise<void> => {
				await invoke(ctx, unitState, 'docker');
				// @ts-expect-error preflight only reads
				await invoke(ctx, restartUnit, 'docker');
				// @ts-expect-error a reading command must give its result
				await invoke(ctx, unitState, 'docker', { ignoreErrors: true });
			};

			expect(check).toBeTypeOf('function');
		});

		it('`build` does not take a secret', () => {
			defineCommand({
				name: 'login',
				readOnly: false,
				// @ts-expect-error a value with `NotAnArgument` is not an argument
				build: (token: string & NotAnArgument) => rawShell`login ${token}`,
			});

			expect(unitState.name).toBe('systemctl show');
		});
	});
});
