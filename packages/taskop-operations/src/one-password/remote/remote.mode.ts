import { defineOperation, ensure, hostMemo, invoke, remote } from 'taskop-core';
import type { ExecResult, HostContext, PreflightContext, RemoteSecretHost, StepResult } from 'taskop-core';
import {
	fileReadable,
	missingPrograms,
	opConnectHeartbeat,
	opEnvironment,
	opInject,
	opMissingReferences,
	opRead,
	opRun,
	opTokenFile,
	opWhoami,
} from 'taskop-shell';
import type { OnePasswordAuth } from 'taskop-shell';
import { globSync } from 'tinyglobby';

import { OperationError } from '../../shared/index.ts';

import type { OnePasswordTemplate } from '../one-password.types.ts';
import { readTemplate, toFilePath } from '../template-references.utils.ts';

import type { OnePasswordRemoteOptions, RemoteOnePassword, RemoteOnePasswordApi, RemoteSecretKey } from './remote.types.ts';

const Quietly = { quiet: true };

const hostOf = (ctx: HostContext): RemoteSecretHost => ({ name: ctx.host.name, connection: ctx.host.connection, vars: ctx.vars });

// `op` on the host, signed in to Connect or with a service account token: values never reach `taskop`
export const createRemoteOnePassword = (options: OnePasswordRemoteOptions): RemoteOnePassword => {
	const { name, hosts } = options;
	const checkedKey = Symbol(`one-password:${name}`);
	const references = new Set<string>();
	const templateContents = new Map<OnePasswordTemplate, string>();
	const preflight = options.preflight ?? (options.connect ? 'keys' : 'auth');

	const authFor = (host: RemoteSecretHost): OnePasswordAuth => (
		options.connect
			? { kind: 'connect', connect: options.connect(host) }
			: { kind: 'service-account', serviceAccount: options.serviceAccount }
	);

	const declaredReferences = (): string[] => [
		...new Set([...references, ...[...templateContents.keys()]
			.flatMap((template) => template.references)]),
	];

	const verifyInstalled = async (ctx: HostContext, auth: OnePasswordAuth): Promise<void> => {
		const host = ctx.host.name;

		if ((await invoke(ctx, missingPrograms, ['op'], Quietly)).length > 0) {
			throw new OperationError('operations.one-password.op-missing', { name, hostName: host });
		}

		if (!await invoke(ctx, fileReadable, opTokenFile(auth), Quietly)) {
			throw new OperationError('operations.one-password.token-unreadable', { name, path: opTokenFile(auth), hostName: host });
		}
	};

	const verifySignedIn = async (ctx: HostContext, auth: OnePasswordAuth): Promise<void> => {
		const failure = auth.kind === 'connect'
			? await invoke(ctx, opConnectHeartbeat, auth.connect.url, Quietly)
			: await invoke(ctx, opWhoami, auth, Quietly);

		if (failure === null) {
			return;
		}

		if (auth.kind === 'connect') {
			throw new OperationError(
				'operations.one-password.connect-unreachable',
				{ name, url: auth.connect.url, hostName: ctx.host.name, detail: failure },
			);
		}

		throw new OperationError('operations.one-password.remote-not-signed-in', { name, hostName: ctx.host.name, detail: failure });
	};

	const verifyKeys = async (ctx: HostContext, auth: OnePasswordAuth): Promise<void> => {
		const declared = declaredReferences();

		if (preflight === 'auth' || declared.length === 0) {
			return;
		}

		const missing = await invoke(ctx, opMissingReferences, { auth, references: declared }, Quietly);

		if (missing.length > 0) {
			throw new OperationError('operations.one-password.unreadable-keys', { name, hostName: ctx.host.name, references: missing });
		}
	};

	const verify = async (ctx: HostContext): Promise<void> => {
		const auth = authFor(hostOf(ctx));

		await verifyInstalled(ctx, auth);
		await verifySignedIn(ctx, auth);
		await verifyKeys(ctx, auth);
	};

	// once per host: the preflight, the first key in `env` and the API share the result
	const check = async (ctx: HostContext): Promise<void> =>
		hostMemo(ctx)
			.getOrSet(checkedKey, async () => verify(ctx));

	const key = (reference: string): RemoteSecretKey => {
		references.add(reference);

		return {
			label: `${name}:${reference}`,
			reference,
			environment: (host) => opEnvironment(authFor(host)),
			expression: () => opRead.build(reference),
			prepare: check,
		};
	};

	const template = (filePath: string | URL): OnePasswordTemplate => {
		const { template: declared, content } = readTemplate(filePath);

		templateContents.set(declared, content);

		return declared;
	};

	const templates = (pattern: string, { cwd }: { cwd?: string | URL } = {}): OnePasswordTemplate[] =>
		globSync(pattern, { cwd: toFilePath(cwd ?? '.'), absolute: true })
			.sort()
			.map(template);

	const contentOf = (declared: OnePasswordTemplate): string => {
		const content = templateContents.get(declared);

		if (content === undefined) {
			throw new OperationError('operations.one-password.undeclared-template', { name, path: declared.path });
		}

		return content;
	};

	return defineOperation((ctx): RemoteOnePasswordApi => ({
		inject: async (declared, { output, mode = '0600', owner, transform }): Promise<StepResult> => {
			const content = transform ? transform(contentOf(declared)) : contentOf(declared);

			return ensure(ctx, {
				name: `op inject ${output}`,
				// the values exist only on the host: there is nothing to compare before rendering
				check: async () => Promise.resolve(false),
				apply: async () => {
					await check(ctx);

					const outcome = await invoke(ctx, opInject, { auth: authFor(hostOf(ctx)), output, mode, owner }, { input: content });

					return outcome.executed && outcome.result;
				},
			});
		},
		// `remote`, not `invoke`: the caller decides whether the command only reads, and gets its whole `ExecResult`
		run: async ({ envFile, command, ...commandOptions }): Promise<ExecResult> => {
			const content = contentOf(envFile);

			await check(ctx);

			const run = opRun.build({ auth: authFor(hostOf(ctx)), envFile: content, command });

			return remote(ctx, { ...commandOptions, name: opRun.name })`${run}`;
		},
	}), {
		name,
		key,
		template,
		templates,
		hosts,
		host: async (ctx: PreflightContext): Promise<void> => check(ctx),
	});
};
