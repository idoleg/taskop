import { quoteShellArgument, RawShell } from 'taskop-shell';
import type { ShellPart } from 'taskop-shell';

import type { SecretMasker } from '../services/index.ts';
import { CoreError } from '../shared/index.ts';

import { isRemoteSecretExpression } from './secrets/index.ts';
import type { RemoteSecretExpression, RemoteSecretHost } from './secrets/index.ts';

// A plain string, a local `SecretValue` or a remote secret computed on the host
export type CommandEnvValue = RemoteSecretExpression | string;

export type CommandEnv = Readonly<Record<string, CommandEnvValue>>;

export interface EnvScript {
	// what runs: assignments, then the command
	readonly script: RawShell;
	// what logs and `--check` show: placeholders instead of secrets; text only, nothing runs it
	readonly display: string;
	// a local secret is inside the script: it must not become an argument of the remote bash
	readonly viaStdin: boolean;
	readonly remoteSecrets: readonly RemoteSecretExpression[];
}

const EnvNamePattern = /^[A-Za-z_]\w*$/;

const assertEnvNames = (names: readonly string[]): void => {
	const invalid = names.filter((name) => !EnvNamePattern.test(name));

	if (invalid.length > 0) {
		throw new CoreError('core.env.invalid-names', { names: invalid });
	}
};

const LineBreak: ShellPart = { kind: 'code', text: '\n' };

// One `RawShell` for all the lines, so one check and one prologue; not `raw()`, which would mark every command.
const join = (lines: readonly RawShell[]): RawShell => new RawShell(
	lines.flatMap((line, index) => (index === 0 ? line.parts : [LineBreak, ...line.parts])),
	lines.some((line) => line.unescaped),
);

// `export NAME="$(cmd)"` always exits 0 and swallows a failure of `cmd` even under `set -e`: assignment and export
// are separate statements.
const exportLine = (name: string): ShellPart => ({ kind: 'code', text: `\nexport ${name}` });

const assignment = (name: string, value: string): RawShell => new RawShell(
	[{ kind: 'code', text: `${name}=` }, { kind: 'value', value, bypassed: false }, exportLine(name)],
	false,
);

// The display only names what the script assigns: a label is text for people, never parsed as shell code.
const displayAssignment = (name: string, shown: string): string => `${name}=${shown}\nexport ${name}`;

interface EnvLine {
	readonly script: RawShell;
	readonly display: string;
	readonly local: boolean;
}

const remoteLine = (name: string, secret: RemoteSecretExpression, host: RemoteSecretHost | undefined): EnvLine => {
	if (host === undefined) {
		throw new CoreError('core.env.remote-secret-local', { label: secret.label });
	}

	const expression = secret.expression(host);
	const parts: readonly ShellPart[] = [
		{ kind: 'code', text: `${name}="$(` },
		...expression.parts,
		{ kind: 'code', text: ')"' },
		exportLine(name),
	];

	return {
		script: new RawShell(parts, expression.unescaped),
		display: displayAssignment(name, `<remote:${secret.label}>`),
		local: false,
	};
};

export const buildEnvScript = (
	env: CommandEnv,
	command: RawShell,
	{ host, masker }: { host?: RemoteSecretHost; masker: SecretMasker },
): EnvScript => {
	const entries = Object.entries(env);

	assertEnvNames(entries.map(([name]) => name));

	const remoteSecrets = entries.flatMap(([, value]) => (isRemoteSecretExpression(value) ? [value] : []));
	const lines = entries.map(([name, value]): EnvLine => {
		if (isRemoteSecretExpression(value)) {
			return remoteLine(name, value, host);
		}

		const secret = masker.containsSecret(value);

		return {
			script: assignment(name, value),
			display: displayAssignment(name, secret ? '***' : quoteShellArgument(value)),
			local: secret,
		};
	});
	const environments = host === undefined ? [] : remoteSecrets.map((secret) => secret.environment(host));
	// two keys of one source need its environment once
	const uniqueEnvironments = environments.filter((environment, index) =>
		environments.findIndex((other) => other.text === environment.text) === index);
	const environmentTexts = uniqueEnvironments.map((environment) => environment.text);

	return {
		script: join([...uniqueEnvironments, ...lines.map((line) => line.script), command]),
		display: [...environmentTexts, ...lines.map((line) => line.display), command.text].join('\n'),
		viaStdin: lines.some((line) => line.local),
		remoteSecrets,
	};
};
