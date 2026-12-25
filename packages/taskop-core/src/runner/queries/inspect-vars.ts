import { randomUUID } from 'node:crypto';
import path from 'node:path';

import { errorText } from 'taskop-shell/errors';
import type { TaskopText } from 'taskop-shell/errors';

import { collectDeclaredVars, toVarProblem } from '../../config/index.ts';
import { bindContext, createRunContext, createRunResources, createRunServices, expireContext } from '../../context/index.ts';
import { createPlan, resolveHostFilter } from '../../plan/index.ts';
import {
	completeRuntime,
	createEventBus,
	createInteractionQueue,
	createSecretMasker,
	nonInteractive,
	systemClock,
} from '../../services/index.ts';
import { mapSequential } from '../../shared/index.ts';

import type { Host, ValidatedConfig, VarLevel } from '../../config/index.ts';
import type { RunContext, RunData, RunMode, RunResources, VarsRecord } from '../../context/index.ts';
import type { Selection } from '../../plan/index.ts';
import type { RunEvent } from '../../run-model/index.ts';
import type { Clock, Runtime, SecretMasker, Transport } from '../../services/index.ts';
import type { CoreIssue, VarProblem } from '../../shared/index.ts';
import { resolveConnection, resolveHostVars, toContextConnection } from '../hosts/index.ts';
import { resolveVars } from '../vars/index.ts';

export interface InspectVarsOptions {
	// tasks whose declared vars are shown too: `base:ufw`, `deploy`; their hosts are chosen as in `taskop run`.
	// Without selectors — the hosts of `hosts`, every host without it
	readonly selection: Selection;
	// `--var` is in `mode.vars`
	readonly mode: RunMode;
	// the local transport of var functions; the default one when not given
	readonly runtime?: Partial<Runtime>;
	// the directory of taskop.config.ts, for `localPath` in var functions
	readonly rootDirectory?: string;
	readonly clock?: Clock;
	// a host is resolved, in the order of the config: its block can be shown before the next hosts
	readonly onHost?: (host: InspectedHostVars) => void;
}

export interface InspectedVar {
	readonly key: string;
	// as text, secrets masked
	readonly value: string;
	readonly level: VarLevel;
}

export interface InspectedTaskVars {
	readonly taskId: string;
	readonly vars: readonly InspectedVar[];
	readonly errors: readonly VarProblem[];
}

export interface InspectedHostVars {
	readonly hostName: string;
	// `false` — a var function of the host failed: `vars` and `tasks` are empty, the reason is in `errors`
	readonly resolved: boolean;
	// the config < the host < `--var`: what `ctx.vars` gets before the declared vars of a task
	readonly vars: readonly InspectedVar[];
	readonly tasks: readonly InspectedTaskVars[];
	// the error of a var function: a coded one of the core or the message of user code
	readonly errors: readonly TaskopText[];
}

export interface InspectedVars {
	// in the order of the config
	readonly hosts: readonly InspectedHostVars[];
	// errors of the selection (unknown hosts, a plan with errors) besides those shown under the tasks
	readonly planErrors: readonly CoreIssue[];
	// a var function of the config failed: no host is resolved
	readonly errors: readonly TaskopText[];
}

interface InspectedHost {
	readonly host: Host;
	// tasks of the plan on this host: their declared vars are shown
	readonly taskIds: readonly string[];
}

interface Selected {
	readonly hosts: readonly InspectedHost[];
	readonly planErrors: readonly CoreIssue[];
}

// masked like any event: a value or a message of a var function may hold a secret
const maskedErrorText = (error: unknown, masker: SecretMasker): TaskopText => masker.maskDeep(errorText(error));

const formatValue = (value: unknown, masker: SecretMasker): string =>
	masker.mask(typeof value === 'string' ? value : JSON.stringify(value) ?? String(value));

const mergedVars = (configVars: VarsRecord, hostVars: VarsRecord, cliVars: RunMode['vars'], masker: SecretMasker): InspectedVar[] => {
	const keys = [...new Set([...Object.keys(configVars), ...Object.keys(hostVars), ...Object.keys(cliVars)])];

	return keys.map((key): InspectedVar => {
		if (Object.hasOwn(cliVars, key)) {
			return { key, value: formatValue(cliVars[key], masker), level: 'cli' };
		}

		return hostVars[key] === undefined
			? { key, value: formatValue(configVars[key], masker), level: 'config' }
			: { key, value: formatValue(hostVars[key], masker), level: 'host' };
	});
};

const inspectTasks = (
	config: ValidatedConfig,
	taskIds: readonly string[],
	host: Host,
	sources: { readonly config: VarsRecord; readonly host: VarsRecord; readonly cli: RunMode['vars'] },
	masker: SecretMasker,
): InspectedTaskVars[] =>
	config.tasks
		.filter((task) => taskIds.includes(task.id) && task.task.vars !== undefined)
		.map((task) => {
			const collected = collectDeclaredVars(task.task.vars ?? {}, sources);

			return {
				taskId: task.id,
				vars: Object.entries(collected.values).map(([key, value]) => ({
					key,
					value: formatValue(value, masker),
					level: collected.sources[key] ?? 'default',
				})),
				errors: collected.errors.map((error) =>
					masker.maskDeep(toVarProblem({ ownerKind: 'task', owner: task.id }, host.name, error))),
			};
		});

// With selectors — the hosts of their plan, exactly as `taskop run` with the same arguments; without — the hosts of `--hosts`,
// every host without it.
const selectHosts = (config: ValidatedConfig, { selection, mode }: InspectVarsOptions): Selected => {
	if (selection.selectors.length > 0) {
		const plan = createPlan(config, selection, mode.vars);

		return {
			hosts: plan.hosts.flatMap((planned) => config.hosts.filter((host) => host.name === planned.name).map((host) => ({
				host,
				taskIds: plan.tasks.filter((run) => planned.taskIds.includes(run.id)).map((run) => run.taskId),
			}))),
			planErrors: plan.errors,
		};
	}

	if (selection.hosts === undefined || selection.hosts.length === 0) {
		return { hosts: config.hosts.map((host) => ({ host, taskIds: [] })), planErrors: [] };
	}

	const filter = resolveHostFilter(config, selection.hosts);

	return {
		hosts: config.hosts.filter((host) => filter.hostNames?.has(host.name)).map((host) => ({ host, taskIds: [] })),
		planErrors: filter.errors,
	};
};

// A run of its own without hosts: var functions get the context they get in `taskop run`, a question fails at once.
interface InspectRun {
	readonly run: RunResources;
	readonly runData: RunData;
	readonly masker: SecretMasker;
	readonly localTransport: Transport;
}

const createInspectRun = (options: InspectVarsOptions): InspectRun => {
	const clock = options.clock ?? systemClock;
	const masker = createSecretMasker();
	const bus = createEventBus<RunEvent>({ runId: randomUUID(), clock, masker });
	const localTransport = completeRuntime(options.runtime).createTransport({ kind: 'local' });
	const run = createRunResources({
		bus,
		clock,
		masker,
		interaction: createInteractionQueue({ interaction: nonInteractive(), bus }),
		localTransport,
		rootDirectory: path.resolve(options.rootDirectory ?? '.'),
	});

	return { run, runData: { mode: options.mode, signal: new AbortController().signal }, masker, localTransport };
};

const withRunContext = async <Result>(
	{ run, runData }: InspectRun,
	contextVars: VarsRecord,
	use: (ctx: RunContext) => Promise<Result>,
): Promise<Result> => {
	const ctx = bindContext(createRunContext(runData, contextVars), createRunServices(run));

	try {
		return await use(ctx);
	} finally {
		expireContext(ctx);
	}
};

// like the runner: the config vars without vars in the context, the host vars with them and the regular connection
const resolveHost = async (inspectRun: InspectRun, host: Host, contextVars: VarsRecord): Promise<VarsRecord> => {
	const connection = await withRunContext(inspectRun, contextVars, async (ctx) => resolveConnection(host, ctx, false));
	const { run, runData } = inspectRun;

	return resolveHostVars({ run, runData, vars: contextVars }, host, toContextConnection(connection));
};

// a failed function of one host doesn't hide the others
const inspectHost = async (
	config: ValidatedConfig,
	inspectRun: InspectRun,
	{ host, taskIds }: InspectedHost,
	configVars: VarsRecord,
): Promise<InspectedHostVars> => {
	const { masker, runData: { mode } } = inspectRun;

	try {
		const hostVars = await resolveHost(inspectRun, host, { ...configVars, ...mode.vars });

		return {
			hostName: host.name,
			resolved: true,
			vars: mergedVars(configVars, hostVars, mode.vars, masker),
			tasks: inspectTasks(config, taskIds, host, { config: configVars, host: hostVars, cli: mode.vars }, masker),
			errors: [],
		};
	} catch (error) {
		return { hostName: host.name, resolved: false, vars: [], tasks: [], errors: [maskedErrorText(error, masker)] };
	}
};

// The vars of hosts as a run would resolve them, without connecting: functions are called (secrets are read and masked),
// then merged; with selectors — also the declared vars of those tasks, checked against their schemas.
export const inspectVars = async (config: ValidatedConfig, options: InspectVarsOptions): Promise<InspectedVars> => {
	const selected = selectHosts(config, options);

	if (selected.hosts.length === 0) {
		return { hosts: [], planErrors: selected.planErrors, errors: [] };
	}

	const inspectRun = createInspectRun(options);
	const { masker, localTransport } = inspectRun;

	try {
		const configVars = await withRunContext(inspectRun, {}, async (ctx) => resolveVars(config.vars ?? {}, ctx));
		// one after another, like connecting in a run
		const hosts = await mapSequential(
			selected.hosts,
			async (item) => {
				const inspected = await inspectHost(config, inspectRun, item, configVars);

				options.onHost?.(inspected);

				return inspected;
			},
		);
		const taskErrors = new Set(hosts.flatMap((host) =>
			host.tasks.flatMap((task) => task.errors.map((error) => JSON.stringify(error)))));

		// a value that doesn't fit a schema is an error of the plan too: shown under its task, not twice
		return { hosts, planErrors: selected.planErrors.filter((error) => !taskErrors.has(JSON.stringify(error))), errors: [] };
	} catch (error) {
		return { hosts: [], planErrors: selected.planErrors, errors: [maskedErrorText(error, masker)] };
	} finally {
		await localTransport.close();
	}
};
