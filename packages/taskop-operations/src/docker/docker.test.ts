import { describe, expect, it } from 'vitest';

import { composeEnvFile, composeExecArgs, composeUpArgs, dockerRunArgs, secretEnvInput } from './docker.utils.ts';

// The arguments of the commands and env files shared by the methods; the commands themselves are tested in
// `taskop-shell`, what a method sends — in `<method>/<method>.snapshot.test.ts`.

describe('docker arguments', () => {
	it.each<[boolean | string | number | undefined, number | undefined]>([
		[undefined, undefined],
		[false, undefined],
		[true, 0],
		['5m', 300],
		// a fraction of a second is rounded up: `--wait-timeout 0` would mean no timeout
		[1500, 2],
	])('up: wait %j', (wait, waitSeconds) => {
		expect(composeUpArgs({ projectDirectory: '/app', wait })).toEqual({ projectDirectory: '/app', waitSeconds });
	});

	it('run and exec: the names of the secrets, their values go through stdin', () => {
		expect(dockerRunArgs({ image: 'postgres:16-alpine', command: ['psql'], secretEnv: { PGPASSWORD: 'x' } }))
			.toEqual({ image: 'postgres:16-alpine', command: ['psql'], env: {}, secretEnvNames: ['PGPASSWORD'] });
		expect(composeExecArgs({ projectDirectory: '/app', service: 'db', command: ['psql'], secretEnv: { PGPASSWORD: 'x' } }))
			.toEqual({ projectDirectory: '/app', service: 'db', command: ['psql'], env: {}, secretEnvNames: ['PGPASSWORD'] });
		expect(secretEnvInput({ A: 'one', B: 'two' }, 'data')).toBe('one\ntwo\ndata');
		expect(secretEnvInput({}, undefined)).toBeUndefined();
	});

	it.each<[string, () => unknown, object]>([
		[
			'an invalid env name',
			(): unknown => dockerRunArgs({ image: 'alpine', command: ['true'], env: { 'A B': '1' } }),
			{ code: 'operations.docker.invalid-env-names', details: { owner: 'docker run', names: ['A B'] } },
		],
		[
			'secretEnv without a command',
			(): unknown => dockerRunArgs({ image: 'alpine', secretEnv: { A: '1' } }),
			{ code: 'operations.docker.secret-env-without-command', details: {} },
		],
		[
			'a secret with a line break',
			(): unknown => secretEnvInput({ A: 'one\ntwo' }, undefined),
			{ code: 'operations.docker.multiline-secret-env', details: {} },
		],
		[
			'exec with an invalid secret name',
			(): unknown => composeExecArgs({ projectDirectory: '/app', service: 'db', command: ['true'], secretEnv: { '1A': 'x' } }),
			{ code: 'operations.docker.invalid-env-names', details: { owner: 'docker compose exec', names: ['1A'] } },
		],
		[
			'exec without a command',
			(): unknown => composeExecArgs({ projectDirectory: '/app', service: 'db', command: [] }),
			{ code: 'operations.docker.empty-exec-command', details: { service: 'db' } },
		],
	])('%s is an error', (_, build, error) => {
		expect(build).toThrow(expect.objectContaining(error));
	});
});

describe('composeEnvFile', () => {
	it('single-quotes every value, keeping $, #, quotes and backslashes as they are', () => {
		expect(composeEnvFile({ APP_DIRECTORY: '/home/me/app', PASSWORD: 'p$a${X}s#s "w" \\n', EMPTY: '' }))
			.toBe(`APP_DIRECTORY='/home/me/app'\nPASSWORD='p$a\${X}s#s "w" \\n'\nEMPTY=''\n`);
		expect(composeEnvFile({})).toBe('');
	});

	// the details are compared whole: nothing but the names
	it.each<[string, Record<string, string>, object]>([
		[
			'a single quote',
			{ PASSWORD: `it's`, OTHER: 'ok' },
			{ code: 'operations.docker.unquotable-env-values', details: { names: ['PASSWORD'] } },
		],
		['a line break', { KEY: 'one\ntwo' }, { code: 'operations.docker.unquotable-env-values', details: { names: ['KEY'] } }],
		[
			'an invalid name',
			{ 'MY-KEY': 'x' },
			{ code: 'operations.docker.invalid-env-names', details: { owner: 'composeEnvFile', names: ['MY-KEY'] } },
		],
	])('%s is an error that names the variable, not the value', (_, values, error) => {
		expect(() => composeEnvFile(values)).toThrow(expect.objectContaining(error));
	});
});
