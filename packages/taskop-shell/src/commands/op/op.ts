import path from 'node:path';

import { outputLines } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import type { RawShell } from '../../shell/index.ts';
import { defineCommand } from '../define-command.ts';

import type { OnePasswordAuth, OpInjectArgs, OpMissingReferencesArgs, OpRunArgs } from './op.types.ts';

/** Path of the token file of `auth` on the host. */
export const opTokenFile = (auth: OnePasswordAuth): string => (
	auth.kind === 'connect' ? auth.connect.tokenFile : auth.serviceAccount.tokenFile
);

/**
 * The environment `op` needs, as lines of a script: the token is read from its file on the host, so it is never an
 * argument and never leaves the host. Assignment and export are separate: `export X="$(cat …)"` would hide a missing
 * file under `set -e`. Not a command of its own: the core puts it before the commands that read secrets.
 */
export const opEnvironment = (auth: OnePasswordAuth): RawShell => (
	auth.kind === 'connect'
		? rawShell`export OP_CONNECT_HOST=${auth.connect.url}
OP_CONNECT_TOKEN="$(cat -- ${auth.connect.tokenFile})"
export OP_CONNECT_TOKEN`
		: rawShell`OP_SERVICE_ACCOUNT_TOKEN="$(cat -- ${auth.serviceAccount.tokenFile})"
export OP_SERVICE_ACCOUNT_TOKEN`
);

/** One value; its stdout is a secret. Needs `opEnvironment` before it. */
export const opRead = defineCommand({
	name: 'op read',
	readOnly: true,
	secretStdout: true,
	build: (reference: string) => rawShell`op read -- ${reference}`,
	parse: ({ stdout }): string => stdout,
});

// every failure of curl is the answer «Connect is unreachable», with its message
const CurlExitCodes = Array.from({ length: 100 }, (_, code) => code);

const failureOf = ({ exitCode, stderr }: { exitCode: number; stderr: string }): string | null => (
	exitCode === 0 ? null : stderr.trim() || `exit code ${exitCode}`
);

/** Whether the Connect server answers: `/heartbeat` needs no token. `null` — it does, otherwise the error. */
export const opConnectHeartbeat = defineCommand({
	name: 'op connect heartbeat',
	readOnly: true,
	programs: ['curl'],
	signature: 'curl -fsS',
	exitCodes: CurlExitCodes,
	build: (url: string) => rawShell`curl -fsS --max-time 10 -- ${`${url.replace(/\/+$/, '')}/heartbeat`} > /dev/null`,
	parse: failureOf,
});

const NotSignedIn = 1;

/** Whether the service account signs in. `null` — it does, otherwise the error of `op`. */
export const opWhoami = defineCommand({
	name: 'op whoami',
	readOnly: true,
	signature: 'op whoami',
	exitCodes: [0, NotSignedIn],
	build: (auth: OnePasswordAuth) => rawShell`${opEnvironment(auth)}
op whoami > /dev/null`,
	parse: failureOf,
});

/** The references `op` can't read; the values go to /dev/null and never leave the host. */
export const opMissingReferences = defineCommand({
	name: 'op missing references',
	readOnly: true,
	signature: 'for reference in',
	build: ({ auth, references }: OpMissingReferencesArgs) => rawShell`${opEnvironment(auth)}
for reference in ${references}; do
	op read -- "$reference" > /dev/null 2>&1 || printf '%s\n' "$reference"
done`,
	parse: ({ stdout }): string[] => outputLines(stdout).filter((line) => line.trim() !== ''),
});

const InjectChangedMarker = 'taskop:inject-changed';

/**
 * Renders a template of stdin (references only) next to the output and moves it into place only when it differs;
 * the result says whether it did. `mktemp` creates the file with 0600, so the values are never readable by others,
 * even for a moment.
 */
export const opInject = defineCommand({
	name: 'op inject',
	readOnly: false,
	signature: 'rendered="$(mktemp',
	build: ({ auth, output, mode, owner }: OpInjectArgs) => rawShell`${opEnvironment(auth)}
rendered="$(mktemp -- ${path.posix.join(path.posix.dirname(output), '.taskop-inject.XXXXXX')})"
trap 'rm -f "$rendered"' EXIT
op inject --force -o "$rendered" > /dev/null
chmod -- ${mode} "$rendered"
${owner === undefined ? rawShell`true` : rawShell`chown -- ${owner} "$rendered"`}
if ! cmp -s -- "$rendered" ${output}; then mv -f -- "$rendered" ${output}; echo ${InjectChangedMarker}; fi
chmod -- ${mode} ${output}
${owner === undefined ? rawShell`true` : rawShell`chown -- ${owner} ${output}`}`,
	parse: ({ stdout }): boolean => stdout.includes(InjectChangedMarker),
});

/**
 * Runs a command with the variables of an env file resolved by `op run`. The env file is references only, so it may be
 * part of the script; `printf` is a builtin and starts no process. Built for `remote`: the command is the caller's.
 */
export const opRun = defineCommand({
	name: 'op run',
	readOnly: false,
	signature: 'op run',
	build: ({ auth, envFile, command }: OpRunArgs & { readonly command: RawShell }) => rawShell`${opEnvironment(auth)}
op run --env-file <(printf '%s' ${envFile}) -- ${command}`,
});
