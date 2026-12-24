import type { RawShell } from 'taskop-shell';

import type { ContextConnection, HostContext, VarsRecord } from '../../context/index.ts';

// What a source of remote secrets sees of the host it builds shell code for
export interface RemoteSecretHost {
	readonly name: string;
	readonly connection: ContextConnection;
	readonly vars: VarsRecord;
}

// A value computed on the host while the command runs: it never reaches `taskop`. Passed only in `env`.
export interface RemoteSecretExpression {
	// for `--check`, the log and errors: 'server-op:op://…'
	readonly label: string;
	// the environment of the source itself, e.g. its token read from a file
	readonly environment: (host: RemoteSecretHost) => RawShell;
	// prints the value to stdout
	readonly expression: (host: RemoteSecretHost) => RawShell;
	// a check before the first use on a host, for a source not listed in `preflight`; called once per host
	readonly prepare?: (ctx: HostContext) => Promise<void>;
}

export const isRemoteSecretExpression = (value: unknown): value is RemoteSecretExpression => (
	typeof value === 'object'
	&& value !== null
	&& 'expression' in value
	&& typeof value.expression === 'function'
	&& 'environment' in value
	&& typeof value.environment === 'function'
);
