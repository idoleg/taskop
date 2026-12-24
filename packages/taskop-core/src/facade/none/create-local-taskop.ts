import path from 'node:path';

import { allHosts, loadConfig, toConfigLoadInfo } from '../../config/index.ts';
import { createPlan } from '../../plan/index.ts';
import { closeConnections, inspectFacts, inspectVars, listOpenConnections, startRun } from '../../runner/index.ts';
import { completeRuntime, createClock } from '../../services/index.ts';

import type { ValidatedConfig } from '../../config/index.ts';
import type { RunMode } from '../../context/index.ts';
import type { Plan, RunRequest, Selection } from '../../plan/index.ts';
import type { RunHandle } from '../../runner/index.ts';
import { resolveRunMode } from '../resolve-run-mode.ts';
import { TaskopUnsupportedError } from '../taskop-errors.ts';
import type { LocalTaskopOptions, ReloadResult, Taskop, TaskopEventListener, TaskopPaths, TaskopRunOptions } from '../taskop.types.ts';

import { listenForAbandonedRejections, processRejections } from './abandoned-rejections.ts';
import { describeFlows, describeTasks, toGroupInfo, toHostInfo, toModuleInfo } from './describe-config.ts';
import { createExecConfig, ExecTaskId } from './exec-config.ts';

const ControlDirectoryName = '.taskop/cm';

const isSelection = (target: Plan | Selection): target is Selection => 'selectors' in target;

// `isolation: 'none'`: the config is loaded once, in this thread, and kept for the whole session.
export const createLocalTaskop = async (options: LocalTaskopOptions): Promise<Taskop> => {
	const loaded = await loadConfig(options.source, options.loadOptions);
	const { config } = loaded;
	const load = toConfigLoadInfo(loaded);
	const paths: TaskopPaths = {
		configDirectory: loaded.directory,
		controlDirectory: path.join(loaded.directory, ControlDirectoryName),
		rootDirectory: loaded.directory,
	};
	const runtime = completeRuntime(options.runtime);
	const clock = createClock(options.clock ?? { kind: 'system' });
	const connectionsOptions = { controlDirectory: paths.controlDirectory, runProcess: runtime.runProcess };
	const listeners = new Set<TaskopEventListener>();
	const rejections = options.rejections ?? processRejections();
	// From the first run to `close`, not per run: work abandoned at the end of a run may reject much later
	// (`catch { await sleep(…); throw … }`), and is handled quietly then (its run is closed).
	let stopListening: (() => void) | undefined;

	// The events begin on the next tick: the session listeners and `run.subscribe` right after `await` get all of them.
	const start = (
		runConfig: ValidatedConfig,
		request: RunRequest,
		plan: (mode: RunMode) => Plan,
		options: TaskopRunOptions,
	): RunHandle => {
		const mode = resolveRunMode(options.mode, config.defaults);
		const run = startRun(plan(mode), {
			config: runConfig,
			mode,
			interaction: options.interaction,
			signal: options.signal,
			controlDirectory: paths.controlDirectory,
			rootDirectory: paths.rootDirectory,
			configLoad: load,
			request,
			runtime,
			clock,
		});

		run.subscribe((event) => {
			[...listeners].forEach((listener) => listener(event));
		});

		if (!stopListening) {
			stopListening = listenForAbandonedRejections(rejections);
		}

		return run;
	};

	return {
		load,
		paths,
		defaults: config.defaults,
		subscribe: (listener) => {
			listeners.add(listener);

			return () => {
				listeners.delete(listener);
			};
		},
		hosts: async () => Promise.resolve(config.hosts.map(toHostInfo)),
		groups: async () => Promise.resolve(config.groups.map(toGroupInfo)),
		modules: async () => Promise.resolve(config.modules.map(toModuleInfo)),
		tasks: async (query) => Promise.resolve(describeTasks(config, query)),
		flows: async (query) => Promise.resolve(describeFlows(config, query)),
		plan: async (selection, mode) => Promise.resolve(createPlan(config, selection, resolveRunMode(mode, config.defaults).vars)),
		run: async (target, options): Promise<RunHandle> => {
			const selection = isSelection(target) ? target : target.selection;
			const plan = (mode: RunMode): Plan => (isSelection(target) ? createPlan(config, target, mode.vars) : target);

			return Promise.resolve(start(config, { kind: 'run', selection }, plan, options));
		},
		exec: async (exec, options): Promise<RunHandle> => {
			const execConfig = createExecConfig(config, exec.command);
			const plan = (mode: RunMode): Plan => createPlan(execConfig, { selectors: [ExecTaskId], hosts: exec.hosts }, mode.vars);

			return Promise.resolve(start(execConfig, { kind: 'exec', exec }, plan, options));
		},
		vars: async (selection, mode, varsOptions = {}) => inspectVars(config, {
			selection,
			mode: resolveRunMode(mode, config.defaults),
			rootDirectory: paths.rootDirectory,
			runtime,
			clock,
			onHost: varsOptions.onHost,
		}),
		facts: async (query = {}, queryOptions = {}) => inspectFacts(config, {
			hosts: query.hosts ?? [allHosts.name],
			mode: resolveRunMode(queryOptions.mode, config.defaults),
			controlDirectory: paths.controlDirectory,
			rootDirectory: paths.rootDirectory,
			signal: queryOptions.signal,
			onHost: queryOptions.onHost,
			runtime,
			clock,
		}),
		connections: async () => listOpenConnections(config, connectionsOptions),
		disconnect: async (query = {}) => closeConnections(config, query.hosts, connectionsOptions),
		reload: async (): Promise<ReloadResult> =>
			Promise.reject(new TaskopUnsupportedError('core.facade.reload-unsupported')),
		// nothing to release: shared ssh connections outlive the session on purpose (`defaults.keepConnections`)
		close: async (): Promise<void> => {
			listeners.clear();
			stopListening?.();
			stopListening = undefined;

			return Promise.resolve();
		},
	};
};
