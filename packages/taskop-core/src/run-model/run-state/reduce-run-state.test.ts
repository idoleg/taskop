import { describe, expect, it } from 'vitest';

import type { RunMode } from '../../context/index.ts';
import type { Plan } from '../../plan/index.ts';
import type { RunEvent, RunEventInput } from '../run-event.types.ts';

import { createRunState } from './create-run-state.ts';
import { findHost } from './find-run-state.ts';
import { reduceRunState } from './reduce-run-state.ts';
import type { RunState } from './run-state.types.ts';
import { OutputTailSize, SlowestEntriesLimit } from './update-run-state.ts';

const mode: RunMode = {
	check: false,
	diff: false,
	step: false,
	// parallel hosts: disabled until implemented
	// parallel: 1,
	failFast: false,
	forceDeferred: false,
	bootstrap: false,
	timeoutMs: undefined,
	vars: {},
	preflightOnly: false,
	skipPreflight: false,
};

const plan: Plan = {
	selection: { selectors: ['base'] },
	tasks: [
		{ id: 'base:packages', taskId: 'base:packages', moduleName: 'base', name: 'packages', tags: [] },
		{ id: 'base:sshd', taskId: 'base:sshd', moduleName: 'base', name: 'sshd', tags: [], dangerous: 'may drop ssh' },
	],
	hosts: [
		{ name: 'web1', taskIds: ['base:packages', 'base:sshd'] },
		{ name: 'web2', taskIds: ['base:packages'] },
	],
	preflight: [],
	vars: [],
	warnings: [],
	errors: [],
};

const toEvent = (input: RunEventInput, timestamp: number = 1000): RunEvent => ({ ...input, runId: 'run-1', timestamp }) as RunEvent;

const reduceAll = (inputs: readonly RunEventInput[], state: RunState = createRunState()): RunState => (
	inputs.map((input) => toEvent(input)).reduce(reduceRunState, state)
);

const started = reduceAll([{ type: 'run.started', request: { kind: 'run', selection: plan.selection }, plan, mode }]);

describe('reduceRunState', () => {
	it('run.created starts a new state with the run id; run.rejected keeps the errors', () => {
		const emptyPlan = { code: 'core.plan.empty', params: {} } as const;
		const rejected = reduceAll([
			{ type: 'run.created' },
			{ type: 'run.rejected', request: { kind: 'run', selection: plan.selection }, errors: [emptyPlan], warnings: [] },
		], started);

		expect(reduceAll([{ type: 'run.created' }], started)).toEqual({ ...createRunState(), runId: 'run-1' });
		expect(rejected).toMatchObject({ runId: 'run-1', phase: 'rejected', rejection: { errors: [emptyPlan], warnings: [] } });
	});

	it('creates hosts and pending tasks from the plan', () => {
		expect(started).toMatchObject({ runId: 'run-1', phase: 'running', startedAt: 1000 });
		expect(started.hosts.map((host) => host.name)).toEqual(['web1', 'web2']);
		expect(findHost(started, 'web1')).toMatchObject({
			connection: 'pending',
			status: 'pending',
			tasks: [
				{ id: 'base:packages', status: 'pending', steps: [] },
				{ id: 'base:sshd', status: 'pending', steps: [] },
			],
		});
	});

	it('marks a host as rebooting until it is back', () => {
		const rebooting = reduceAll([
			{ type: 'host.rebooting', hostName: 'web1', taskId: 'system:reboot', reasons: [] },
		], started);

		expect(findHost(rebooting, 'web1')?.rebooting).toBe(true);
		expect(findHost(reduceAll([{ type: 'host.rebooted', hostName: 'web1', downtimeMs: 40_000 }], rebooting), 'web1')?.rebooting)
			.toBe(false);
	});

	it('keeps where the commands of a host go: the connection, then the one it moved to', () => {
		const connecting = reduceAll([
			{ type: 'host.connecting', hostName: 'web1', connection: { host: '10.0.0.1', port: 22, user: 'root' } },
		], started);

		expect(findHost(connecting, 'web1')?.endpoint).toEqual({ host: '10.0.0.1', port: 22, user: 'root' });

		const to = { host: '10.0.0.1', port: 2222, user: 'root' };
		const moved = reduceAll([
			{ type: 'host.reconnected', hostName: 'web1', from: { host: '10.0.0.1', port: 22, user: 'root' }, to, reason: 'fallback' },
		], connecting);

		expect(findHost(moved, 'web1')?.endpoint).toEqual(to);
	});

	it('follows a host through connection, tasks, steps, commands and deferred actions', () => {
		const state = reduceAll([
			{ type: 'host.connecting', hostName: 'web1', connection: { host: '***', port: 22 } },
			{ type: 'host.connected', hostName: 'web1', durationMs: 120, keptConnection: false },
			{ type: 'task.started', hostName: 'web1', taskId: 'base:packages' },
			{ type: 'step.started', hostName: 'web1', taskId: 'base:packages', stepId: 1, name: 'apt packages: ufw' },
			{
				type: 'command.started',
				commandId: 7,
				hostName: 'web1',
				taskId: 'base:packages',
				stepId: 1,
				command: 'apt-get install -y ufw',
				readOnly: false,
				transmittedViaStdin: false,
			},
			{ type: 'command.output', commandId: 7, hostName: 'web1', stream: 'stdout', line: 'Setting up ufw', quiet: false },
			{ type: 'command.finished', commandId: 7, hostName: 'web1', exitCode: 0, durationMs: 2300 },
			{
				type: 'step.finished',
				hostName: 'web1',
				taskId: 'base:packages',
				stepId: 1,
				name: 'apt packages: ufw',
				status: 'changed',
				durationMs: 2400,
			},
			{ type: 'deferred.requested', hostName: 'web1', taskId: 'base:packages', actionName: 'restart-ssh' },
			{ type: 'deferred.requested', hostName: 'web1', taskId: 'base:packages', actionName: 'restart-ssh' },
			{ type: 'task.finished', hostName: 'web1', taskId: 'base:packages', status: 'changed', durationMs: 2500 },
			{ type: 'task.skipped', hostName: 'web1', taskId: 'base:sshd', reason: 'step-skip' },
			{ type: 'deferred.started', hostName: 'web1', actionName: 'restart-ssh' },
			{ type: 'deferred.finished', hostName: 'web1', actionName: 'restart-ssh', status: 'changed', durationMs: 300 },
			{ type: 'host.finished', hostName: 'web1', status: 'changed', durationMs: 3100 },
		], started);

		expect(findHost(state, 'web1')).toEqual({
			name: 'web1',
			connection: 'connected',
			connectDurationMs: 120,
			endpoint: { host: '***', port: 22 },
			status: 'changed',
			durationMs: 3100,
			tasks: [
				{
					id: 'base:packages',
					status: 'changed',
					durationMs: 2500,
					steps: [{ id: 1, name: 'apt packages: ufw', status: 'changed', ignored: undefined, durationMs: 2400 }],
				},
				{ id: 'base:sshd', status: 'skipped', skipReason: 'step-skip', steps: [] },
			],
			deferred: [{ name: 'restart-ssh', status: 'changed', durationMs: 300 }],
			// base:packages and the deferred restart-ssh are changed, base:sshd is skipped
			counters: { 'changed': 2, 'failed': 0, 'ok': 0, 'skipped': 1, 'would-change': 0 },
			output: [{ kind: 'command', commandId: 7, stream: 'stdout', line: 'Setting up ufw', quiet: false }],
		});
		expect(state.activeCommands).toEqual([]);
		expect(state.slowestCommands).toEqual([
			{ hostName: 'web1', taskId: 'base:packages', command: 'apt-get install -y ufw', durationMs: 2300 },
		]);
		expect(findHost(state, 'web2')?.status).toBe('pending');
	});

	it('keeps active commands with their start time until they finish', () => {
		const state = reduceRunState(started, toEvent({
			type: 'command.started',
			commandId: 1,
			hostName: 'web1',
			command: 'sleep 10',
			readOnly: true,
			transmittedViaStdin: false,
		}, 5000));

		expect(state.activeCommands).toEqual([
			{ commandId: 1, hostName: 'web1', taskId: undefined, command: 'sleep 10', readOnly: true, startedAt: 5000 },
		]);
	});

	it('marks a host that failed to connect', () => {
		const state = reduceAll([
			{ type: 'host.connecting', hostName: 'web2', connection: { host: '10.0.0.2' } },
			{ type: 'host.failed', hostName: 'web2', error: { name: 'Error', message: 'timeout' }, durationMs: 5000 },
		], started);

		expect(findHost(state, 'web2')).toMatchObject({ connection: 'failed', status: 'failed', error: { message: 'timeout' } });
	});

	it('tracks preflight checks for the run and for each host', () => {
		const error = { name: 'Error', message: 'less than 5 GB' };
		const state = reduceAll([
			{ type: 'preflight.started', checkName: 'client-op' },
			{ type: 'preflight.started', checkName: 'disk-space', hostName: 'web1' },
			{ type: 'preflight.finished', checkName: 'client-op', ok: true, durationMs: 900 },
			{ type: 'preflight.finished', checkName: 'disk-space', hostName: 'web1', ok: false, error, durationMs: 40 },
		], started);

		expect(state.preflight).toEqual([
			{ checkName: 'client-op', hostName: undefined, status: 'ok', error: undefined, durationMs: 900 },
			{ checkName: 'disk-space', hostName: 'web1', status: 'failed', error, durationMs: 40 },
		]);
	});

	it('keeps only the tail of the output and puts logs next to command lines', () => {
		const lines: RunEventInput[] = Array.from({ length: OutputTailSize + 10 }, (_, index) => ({
			type: 'command.output',
			commandId: 1,
			hostName: 'web1',
			stream: 'stdout',
			line: `line ${index}`,
			quiet: false,
		}));
		const state = reduceAll([...lines, { type: 'log', level: 'warn', message: 'careful', hostName: 'web1' }], started);
		const output = findHost(state, 'web1')?.output ?? [];

		expect(output).toHaveLength(OutputTailSize);
		expect(output[0]).toMatchObject({ line: 'line 11' });
		expect(output.at(-1)).toEqual({ kind: 'log', level: 'warn', message: 'careful' });
	});

	it('puts output and logs without a host into the local output', () => {
		const state = reduceAll([
			{ type: 'command.output', commandId: 1, stream: 'stderr', line: 'op: signed in', quiet: true },
			{ type: 'log', level: 'info', message: 'preflight done' },
		], started);

		expect(state.localOutput).toEqual([
			{ kind: 'command', commandId: 1, stream: 'stderr', line: 'op: signed in', quiet: true },
			{ kind: 'log', level: 'info', message: 'preflight done' },
		]);
	});

	it('keeps the slowest steps, including steps of deferred actions', () => {
		const steps: RunEventInput[] = [100, 900, 300, 700, 500, 200, 800].map((durationMs, index) => ({
			type: 'step.finished',
			hostName: 'web1',
			taskId: 'base:packages',
			stepId: index,
			name: `step ${index}`,
			status: 'ok',
			durationMs,
		}));
		const deferredStep: RunEventInput = {
			type: 'step.finished',
			hostName: 'web1',
			actionName: 'restart-ssh',
			stepId: 1,
			name: 'systemctl restart ssh',
			status: 'changed',
			durationMs: 1000,
		};
		const state = reduceAll([...steps, deferredStep], started);

		expect(state.slowestSteps).toHaveLength(SlowestEntriesLimit);
		expect(state.slowestSteps.map((step) => step.durationMs)).toEqual([1000, 900, 800, 700, 500]);
		expect(state.slowestSteps[0]).toMatchObject({ actionName: 'restart-ssh', taskId: undefined });
	});

	it('shows a pending interaction until it is resolved', () => {
		const requested = reduceAll([{
			type: 'interaction.requested',
			requestId: 3,
			kind: 'confirm',
			message: 'Run base:sshd?',
			reason: 'may drop ssh',
			hostName: 'web1',
			taskId: 'base:sshd',
		}], started);

		expect(requested.pendingInteraction).toMatchObject({ requestId: 3, kind: 'confirm' });
		expect(reduceAll([{ type: 'interaction.resolved', requestId: 99 }], requested).pendingInteraction).toBeDefined();
		expect(reduceAll([{ type: 'interaction.resolved', requestId: 3 }], requested).pendingInteraction).toBeUndefined();
	});

	it('adds hosts that are not in the plan', () => {
		const state = reduceAll([{ type: 'task.started', hostName: 'web3', taskId: 'adhoc:exec' }], started);

		expect(state.hosts.map((host) => host.name)).toEqual(['web1', 'web2', 'web3']);
		expect(findHost(state, 'web3')?.tasks).toEqual([{ id: 'adhoc:exec', status: 'running', steps: [] }]);
	});

	it('stores the result when the run finishes', () => {
		const result = { hosts: [], aborted: false, preflightFailed: false, durationMs: 4200, slowestSteps: [] };
		const state = reduceAll([{ type: 'run.finished', result, durationMs: 4200 }], started);

		expect(state).toMatchObject({ phase: 'finished', result, durationMs: 4200 });
	});

	it('ignores unknown event types', () => {
		const unknownEvent = { type: 'something.new', runId: 'run-1', timestamp: 1000 } as unknown as RunEvent;

		expect(reduceRunState(started, unknownEvent)).toBe(started);
	});

	it('does not mutate the previous state', () => {
		const snapshot = structuredClone(started);

		reduceAll([
			{ type: 'task.started', hostName: 'web1', taskId: 'base:packages' },
			{ type: 'task.finished', hostName: 'web1', taskId: 'base:packages', status: 'ok', durationMs: 10 },
		], started);

		expect(started).toEqual(snapshot);
	});
});
