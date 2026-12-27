import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { rawShell, toScript } from '../../shell/index.ts';
import { fixture } from '../../testing.ts';

import type { RawShell } from '../../shell/index.ts';

import {
	opConnectHeartbeat,
	opEnvironment as environmentCommand,
	opInject,
	opMissingReferences,
	opRead,
	opRun,
	opWhoami,
} from './op.ts';
import type { OnePasswordAuth } from './op.types.ts';

const InjectChangedMarker = 'taskop:inject-changed';

const ServiceAccount: OnePasswordAuth = { kind: 'service-account', serviceAccount: { tokenFile: '/etc/op/token' } };

const injectCommand = (auth: OnePasswordAuth, options: { output: string; mode: string }): RawShell => opInject.build({ auth, ...options });

const missingReferencesCommand = (auth: OnePasswordAuth, references: readonly string[]): RawShell => (
	opMissingReferences.build({ auth, references })
);

const parseMissingReferences = (stdout: string): string[] => (
	opMissingReferences.parse({ stdout, stderr: '', exitCode: 0 }, { auth: ServiceAccount, references: [] })
);

const runCommand = (auth: OnePasswordAuth, envFile: string, command: RawShell): RawShell => opRun.build({ auth, envFile, command });

// The fake `op`: knows two references, needs the token in the environment, renders `{{ op://… }}` from stdin.
const FakeOp = `#!/usr/bin/env bash
set -euo pipefail
[ "\${OP_CONNECT_TOKEN:-}" = "connect-token" ] || { echo "no token" >&2; exit 9; }
value() {
	case "$1" in
		"op://Vault/Db/url") printf '%s' "postgres://user:p@ss@db/app" ;;
		"op://Vault/Redis/password") printf '%s' "redis'pass" ;;
		*) echo "[ERROR] could not find item" >&2; return 1 ;;
	esac
}
case "$1" in
	read) value "$2" ;;
	inject)
		output="$4"
		content="$(cat)"
		while [[ "$content" =~ \\{\\{\\ (op://[^}]+)\\ \\}\\} ]]; do
			reference="\${BASH_REMATCH[1]}"
			content="\${content//"{{ $reference }}"/$(value "$reference")}"
		done
		printf '%s\\n' "$content" > "$output"
		;;
	run)
		env_file="$3"
		shift 4
		set -a; . "$env_file"; set +a
		"$@"
		;;
esac
`;

describe('remote 1Password commands through bash', () => {
	let directory = '';
	let auth: Extract<OnePasswordAuth, { kind: 'connect' }>;

	const bash = (script: string, input = ''): ReturnType<typeof spawnSync> =>
		spawnSync('bash', ['-c', `set -euo pipefail; ${script}`], {
			input,
			encoding: 'utf8',
			env: { PATH: `${directory}/bin:${process.env.PATH ?? ''}` },
		});

	beforeEach(() => {
		directory = mkdtempSync(path.join(os.tmpdir(), 'one-password-remote-'));
		spawnSync('mkdir', [path.join(directory, 'bin')]);
		writeFileSync(path.join(directory, 'bin/op'), FakeOp);
		chmodSync(path.join(directory, 'bin/op'), 0o755);
		writeFileSync(path.join(directory, 'token'), 'connect-token');
		auth = { kind: 'connect', connect: { url: 'http://127.0.0.1:8080', tokenFile: path.join(directory, 'token') } };
	});

	afterEach(() => {
		rmSync(directory, { recursive: true, force: true });
	});

	it('the environment exports the token from its file; a missing file fails the script', () => {
		expect(bash(`${toScript(environmentCommand(auth))}\nprintf '%s %s' "$OP_CONNECT_HOST" "$OP_CONNECT_TOKEN"`))
			.toMatchObject({ status: 0, stdout: 'http://127.0.0.1:8080 connect-token' });

		const missing: OnePasswordAuth = { kind: 'connect', connect: { ...auth.connect, tokenFile: path.join(directory, 'none') } };

		expect(bash(`${toScript(environmentCommand(missing))}\necho reached`).status).not.toBe(0);
	});

	it('lists only the references op can not read', () => {
		const references = ['op://Vault/Db/url', 'op://Vault/Gone/key', 'op://Vault/Other item/x'];
		const { stdout } = bash(toScript(missingReferencesCommand(auth, references)));

		expect(parseMissingReferences(String(stdout))).toEqual(['op://Vault/Gone/key', 'op://Vault/Other item/x']);
	});

	it('inject: renders into the output with the mode, reports a change only when the content differs', () => {
		const output = path.join(directory, 'app.env');
		const template = 'DATABASE_URL={{ op://Vault/Db/url }}\nREDIS_PASSWORD={{ op://Vault/Redis/password }}';
		const inject = toScript(injectCommand(auth, { output, mode: '0640' }));

		expect(bash(inject, template)).toMatchObject({ status: 0, stdout: `${InjectChangedMarker}\n` });
		expect(readFileSync(output, 'utf8')).toBe(`DATABASE_URL=postgres://user:p@ss@db/app\nREDIS_PASSWORD=redis'pass\n`);
		expect(statSync(output).mode & 0o777).toBe(0o640);

		expect(bash(inject, template)).toMatchObject({ status: 0, stdout: '' });
		expect(readdirSync(directory).filter((name) => name.startsWith('.taskop-inject'))).toEqual([]);
	});

	it('inject: a reference op can not read fails and leaves the output alone', () => {
		const output = path.join(directory, 'app.env');

		writeFileSync(output, 'old\n');

		expect(bash(toScript(injectCommand(auth, { output, mode: '0600' })), 'X={{ op://Vault/Gone/key }}').status).not.toBe(0);
		expect(readFileSync(output, 'utf8')).toBe('old\n');
		expect(readdirSync(directory).filter((name) => name.startsWith('.taskop-inject'))).toEqual([]);
	});

	it('run: the command gets the variables of the env file', () => {
		const result = bash(toScript(runCommand(auth, 'DATABASE_URL=op://Vault/Db/url\n', rawShell`printenv DATABASE_URL`)));

		// the fake `op run` sources the file as is; resolving references is the job of the real one
		expect(result).toMatchObject({ status: 0, stdout: 'op://Vault/Db/url\n' });
	});
});

describe('the answers of op', () => {
	const output = (stdout: string, exitCode = 0, stderr = ''): { stdout: string; stderr: string; exitCode: number } => (
		{ stdout, stderr, exitCode }
	);

	it('inject says whether it moved the rendered file into place', () => {
		const args = { auth: ServiceAccount, output: '/srv/app.env', mode: '0600' };

		expect(opInject.parse(output(fixture('op/inject.changed')), args)).toBe(true);
		expect(opInject.parse(output(fixture('op/inject.unchanged')), args)).toBe(false);
	});

	it('read gives the value as op prints it, with its newline', () => {
		expect(opRead.parse(output(fixture('op/read.text-field')), 'op://Vault/storage/region')).toBe('eu-central-1\n');
	});

	it('missing references: those op could not read', () => {
		expect(parseMissingReferences(fixture('op/missing-references.one-missing'))).toEqual(['op://Vault/storage/no-such-field']);
	});

	it('whoami: `null` when signed in, otherwise the error of op', () => {
		expect(opWhoami.parse(output(fixture('op/whoami.signed-in')), ServiceAccount)).toBeNull();
		expect(opWhoami.parse(output('', 1, fixture('op/whoami.not-signed-in')), ServiceAccount))
			.toBe('[ERROR] 2026/11/06 13:43:28 account is not signed in');
	});

	it('Connect that does not answer: the error of curl', () => {
		const refused = output(fixture('op/connect-heartbeat.refused'), 7, 'curl: (7) Failed to connect\n');

		expect(opConnectHeartbeat.parse(refused, 'http://127.0.0.1:8080')).toBe('curl: (7) Failed to connect');
		expect(opConnectHeartbeat.parse(output(''), 'http://127.0.0.1:8080')).toBeNull();
	});
});
