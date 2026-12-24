import { quoteShellArgument, RawShell } from 'taskop-shell';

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
	// what logs and `--check` show: placeholders instead of secrets
	readonly display: RawShell;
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

const join = (lines: readonly RawShell[]): RawShell =>
	new RawShell(lines.map((line) => line.text).join('\n'), lines.some((line) => line.unescaped));

// `export NAME="$(cmd)"` always exits 0 and swallows a failure of `cmd` even under `set -e`: assignment and export
// are separate statements.
const assignment = (name: string, value: string): RawShell => new RawShell(`${name}=${value}\nexport ${name}`, false);

interface EnvLine {
	readonly script: RawShell;
	readonly display: RawShell;
	readonly local: boolean;
}

const remoteLine = (name: string, secret: RemoteSecretExpression, host: RemoteSecretHost | undefined): EnvLine => {
	if (host === undefined) {
		throw new CoreError('core.env.remote-secret-local', { label: secret.label });
	}

	const expression = secret.expression(host);

	return {
		script: new RawShell(`${name}="$(${expression.text})"\nexport ${name}`, expression.unescaped),
		display: assignment(name, `<remote:${secret.label}>`),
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
			script: assignment(name, quoteShellArgument(value)),
			display: assignment(name, secret ? '***' : quoteShellArgument(value)),
			local: secret,
		};
	});
	const environments = host === undefined ? [] : remoteSecrets.map((secret) => secret.environment(host));
	// two keys of one source need its environment once
	const uniqueEnvironments = environments.filter((environment, index) =>
		environments.findIndex((other) => other.text === environment.text) === index,
	);

	return {
		script: join([...uniqueEnvironments, ...lines.map((line) => line.script), command]),
		display: join([...uniqueEnvironments, ...lines.map((line) => line.display), command]),
		viaStdin: lines.some((line) => line.local),
		remoteSecrets,
	};
};
