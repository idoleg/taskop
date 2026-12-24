import type { TaskopText } from 'taskop-shell/errors';

import { defineTask, withSingleTask } from '../../config/index.ts';
import { createPlan } from '../../plan/index.ts';
import { facts } from '../../primitives/index.ts';
import { nonInteractive } from '../../services/index.ts';
import { serializedErrorText } from '../../shared/index.ts';

import type { ValidatedConfig } from '../../config/index.ts';
import type { RunMode, TaskContext } from '../../context/index.ts';
import type { HostFacts } from '../../primitives/index.ts';
import type { CoreIssue } from '../../shared/index.ts';
import { startRun } from '../start/index.ts';
import type { StartRunOptions } from '../start/index.ts';

export interface CollectedHost<Value> {
	readonly hostName: string;
	// absent when the host failed or the run was aborted before it
	readonly value?: Value;
	// masked, like every event; an error of user code is its message
	readonly error?: TaskopText;
}

export interface CollectFromHostsOptions<Value = unknown>
	extends Pick<StartRunOptions, 'clock' | 'controlDirectory' | 'rootDirectory' | 'runtime' | 'signal'> {
	// `--hosts`: hosts and groups, including `all`
	readonly hosts: readonly string[];
	readonly mode: RunMode;
	// a host is done, in the order they finish: its block can be shown before the slower hosts.
	// A host the run never finished (Ctrl+C) may be only in the result
	readonly onHost?: (host: CollectedHost<Value>) => void;
}

export interface CollectedFromHosts<Value> {
	// the hosts of `--hosts` in the order of the config
	readonly hosts: readonly CollectedHost<Value>[];
	// unknown hosts or groups: nothing ran
	readonly planErrors: readonly CoreIssue[];
	readonly aborted: boolean;
}

const CollectTaskName = 'collect';

// A query to hosts: a value from every host, not a report. It goes through the runner,
// so connections, `--bootstrap`, jump hosts, secrets and Ctrl+C work as in `taskop run`, but without the preflight checks
// of the config and without frontends; a failed host is an error of that host only.
export const collectFromHosts = async <Value>(
	config: ValidatedConfig,
	name: string,
	options: CollectFromHostsOptions<Value>,
	collect: (ctx: TaskContext) => Promise<Value>,
): Promise<CollectedFromHosts<Value>> => {
	const values = new Map<string, Value>();
	const errors = new Map<string, TaskopText>();
	const collectedHost = (hostName: string): CollectedHost<Value> => ({
		hostName,
		value: values.get(hostName),
		error: errors.get(hostName),
	});
	const queryConfig = withSingleTask(config, {
		moduleName: name,
		preflight: false,
		task: defineTask({
			name: CollectTaskName,
			run: async (ctx) => {
				values.set(ctx.host.name, await collect(ctx));
			},
		}),
	});
	const plan = createPlan(queryConfig, { selectors: [`${name}:${CollectTaskName}`], hosts: options.hosts }, options.mode.vars);

	if (plan.errors.length > 0) {
		return { hosts: [], planErrors: plan.errors, aborted: false };
	}

	const run = startRun(plan, {
		config: queryConfig,
		mode: options.mode,
		interaction: nonInteractive(),
		clock: options.clock,
		controlDirectory: options.controlDirectory,
		runtime: options.runtime,
		rootDirectory: options.rootDirectory,
		signal: options.signal,
	});

	run.subscribe((event) => {
		if (event.type === 'host.failed') {
			errors.set(event.hostName, serializedErrorText(event.error));
		}

		if (event.type === 'task.finished' && event.error !== undefined) {
			errors.set(event.hostName, serializedErrorText(event.error));
		}

		// after `task.finished` and `host.failed` of the host: its value or error is already there
		if (event.type === 'host.finished') {
			options.onHost?.(collectedHost(event.hostName));
		}
	});

	const result = await run.getResult();

	return {
		hosts: plan.hosts.map(({ name: hostName }) => collectedHost(hostName)),
		planErrors: [],
		aborted: result.aborted,
	};
};

// `taskop facts`: the facts of every host of `--hosts`.
export const inspectFacts = async (
	config: ValidatedConfig,
	options: CollectFromHostsOptions<HostFacts>,
): Promise<CollectedFromHosts<HostFacts>> =>
	collectFromHosts(config, 'facts', options, async (ctx) => facts(ctx));
