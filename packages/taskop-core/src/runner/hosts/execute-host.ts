import { bindContext, createHostServices, createTaskContext, expireContext } from '../../context/index.ts';
import { maxStatus } from '../../execution/index.ts';
import { mapSequential, serializeError } from '../../shared/index.ts';

import type { ValidatedTask } from '../../config/index.ts';
import type { TaskContext, VarsRecord } from '../../context/index.ts';
import type { PlannedHost, PlannedTask } from '../../plan/index.ts';
import type { TaskSkipReason } from '../../run-model/index.ts';
import type { CoreText } from '../../shared/index.ts';
import { runDeferred } from '../phases/index.ts';
import { contextBinding, contextVars } from '../session/index.ts';
import type { ConnectedHost, Outcome, RunSession, RunSetup } from '../session/index.ts';
import { watchUndeclaredVars } from '../vars/index.ts';

// Why a whole host doesn't run: it failed to connect, or a preflight check (or the run vars) failed.
export type HostSkipReason = Extract<TaskSkipReason, 'host-failed' | 'preflight-failed'>;

const skipTask = (setup: RunSetup, hostName: string, taskId: string, reason: TaskSkipReason): Outcome => {
	setup.bus.emit({ type: 'task.skipped', hostName, taskId, reason });

	return { status: 'skipped' };
};

const finishHost = (setup: RunSetup, planned: PlannedHost, startedAt: number, outcome: Outcome): Outcome => {
	setup.bus.emit({
		type: 'host.finished',
		hostName: planned.name,
		status: outcome.status,
		durationMs: setup.clock.monotonic() - startedAt,
	});

	return outcome;
};

// `dangerous` tasks are confirmed through the Interaction port: `--yes`, `!` in the selector or a question,
// never silently. `!` is already in the plan, which was shown before the run. `--check` changes nothing,
// so there is nothing to confirm yet.
// A selector with `!` or a flow with `!`: the confirmation is in the plan, for every run of the task.
const confirmDangerous = async (session: RunSession, hostName: string, run: PlannedTask, task: ValidatedTask): Promise<boolean> => (
	task.task.dangerous === undefined
	|| session.mode.check
	|| run.confirmed === true
	|| session.run.interaction.confirm({
		message: { code: 'core.ask.dangerous-task', params: { runId: run.id, hostName } } satisfies CoreText,
		context: { hostName, taskId: run.id, reason: task.task.dangerous },
		signal: session.signal,
		nonInteractiveHint: { code: 'core.ask.dangerous-task-hint', params: { taskId: task.id } } satisfies CoreText,
	})
);

type StepDecision = 'abort' | 'run' | 'skip';

// `--step`: every task asks first, through the Interaction port; without a terminal it is an error, not a silent run.
const askStep = async (session: RunSession, hostName: string, run: PlannedTask): Promise<StepDecision> => (
	session.mode.step
		? session.run.interaction.select<StepDecision>({
			message: { code: 'core.ask.step', params: { runId: run.id, hostName } } satisfies CoreText,
			context: { hostName, taskId: run.id, reason: 'step' },
			signal: session.signal,
			options: [
				{ value: 'run', label: { code: 'core.ask.step-run', params: {} } satisfies CoreText },
				{ value: 'skip', label: { code: 'core.ask.step-skip', params: {} } satisfies CoreText },
				{
					value: 'abort',
					label: { code: 'core.ask.step-abort', params: {} } satisfies CoreText,
					hint: { code: 'core.ask.step-abort-hint', params: {} } satisfies CoreText,
				},
			],
			nonInteractiveHint: { code: 'core.ask.step-hint', params: {} } satisfies CoreText,
		})
		: 'run'
);

// The questions before a task: `--step`, then the confirmation of a dangerous one; `undefined` — the task runs.
const askBeforeTask = async (
	session: RunSession,
	hostName: string,
	run: PlannedTask,
	task: ValidatedTask,
): Promise<TaskSkipReason | undefined> => {
	const decision = await askStep(session, hostName, run);

	if (decision === 'skip') {
		return 'step-skip';
	}

	if (decision === 'abort') {
		session.abort();

		return 'aborted';
	}

	if (!await confirmDangerous(session, hostName, run, task)) {
		return 'declined';
	}

	return undefined;
};

// A var the task reads without declaring it is a debug message, not an error.
const createRunTaskContext = (
	session: RunSession,
	connected: ConnectedHost,
	run: PlannedTask,
	declared: VarsRecord,
	declaredKeys: readonly string[],
): TaskContext => {
	const { bus } = session;
	const { host, resources } = connected;
	const vars = watchUndeclaredVars(contextVars(session, connected, declared), declaredKeys, (key) => {
		bus.emit({
			type: 'log',
			level: 'debug',
			hostName: host.name,
			taskId: run.id,
			message: { code: 'core.log.undeclared-var', params: { key } } satisfies CoreText,
		});
	});

	return bindContext(
		createTaskContext(session.runData, contextBinding(connected, vars), run.id),
		createHostServices(session.run, resources, { hostName: host.name, taskId: run.id }),
	);
};

// Events and the context carry the id of the run (`edge:health#2` for a repeat); the code and the vars are of the task.
const runTask = async (session: RunSession, connected: ConnectedHost, run: PlannedTask, task: ValidatedTask): Promise<Outcome> => {
	const { bus, clock } = session;
	const { host } = connected;
	const startedAt = clock.monotonic();
	const fail = (error: unknown): Outcome => {
		const serialized = serializeError(error);

		bus.emit({
			type: 'task.finished',
			hostName: host.name,
			taskId: run.id,
			status: 'failed',
			error: serialized,
			durationMs: clock.monotonic() - startedAt,
		});

		return { status: 'failed', error: serialized };
	};

	// the question is a part of the task: started → declined (skipped) or failed (no terminal) or the work itself
	bus.emit({ type: 'task.started', hostName: host.name, taskId: run.id });

	let skipReason: TaskSkipReason | undefined;

	try {
		skipReason = await askBeforeTask(session, host.name, run, task);
	} catch (error) {
		// the question was withdrawn by the abort of the run (SIGTERM, the facade's signal): the task didn't start
		if (session.signal.aborted && error === session.signal.reason) {
			return skipTask(session, host.name, run.id, 'aborted');
		}

		return fail(error);
	}

	if (skipReason !== undefined) {
		return skipTask(session, host.name, run.id, skipReason);
	}

	const declared = connected.declared.tasks.get(task.id) ?? {};
	const ctx = createRunTaskContext(session, connected, run, declared, Object.keys(task.task.vars ?? {}));
	const collectSteps = session.steps.track({ hostName: host.name, taskId: run.id });

	try {
		await task.task.run(ctx, declared);

		const status = maxStatus(collectSteps());

		bus.emit({ type: 'task.finished', hostName: host.name, taskId: run.id, status, durationMs: clock.monotonic() - startedAt });

		return { status };
	} catch (error) {
		collectSteps();

		return fail(error);
	} finally {
		// a ctx captured in a closure must not outlive its task (ContextExpiredError)
		expireContext(ctx);
	}
};

const skipReasonFor = (session: RunSession, hostFailed: boolean): TaskSkipReason | undefined => {
	if (session.signal.aborted || session.isStopped()) {
		return 'aborted';
	}

	return hostFailed ? 'host-failed' : undefined;
};

const runTasks = async (session: RunSession, connected: ConnectedHost, planned: PlannedHost): Promise<Outcome[]> =>
	mapSequential(planned.taskIds, async (taskId, done) => {
		const reason = skipReasonFor(session, done.some((outcome) => outcome.status === 'failed'));
		const run = session.plan.tasks.find((item) => item.id === taskId);
		const task = session.config.tasks.find((item) => item.id === run?.taskId);

		if (reason || !run || !task) {
			return skipTask(session, planned.name, taskId, reason ?? 'filtered');
		}

		const outcome = await runTask(session, connected, run, task);

		if (outcome.status === 'failed' && session.mode.failFast) {
			session.stop();
		}

		return outcome;
	});

// Every task of the host is reported as skipped: a failed connection fails the host, a failed preflight only skips it.
export const skipHost = (setup: RunSetup, planned: PlannedHost, reason: HostSkipReason): Outcome => {
	const startedAt = setup.clock.monotonic();

	planned.taskIds.forEach((taskId) => skipTask(setup, planned.name, taskId, reason));

	return finishHost(setup, planned, startedAt, { status: reason === 'host-failed' ? 'failed' : 'skipped' });
};

// The whole plan of the host in order, then its deferred actions; a failed task stops only this host.
export const executeHost = async (session: RunSession, planned: PlannedHost, connected: ConnectedHost): Promise<Outcome> => {
	const startedAt = session.clock.monotonic();
	const taskOutcomes = await runTasks(session, connected, planned);
	const deferredOutcomes = await runDeferred(session, connected, {
		hostFailed: taskOutcomes.some((outcome) => outcome.status === 'failed'),
	});
	const outcomes = [...taskOutcomes, ...deferredOutcomes];

	if (deferredOutcomes.some((outcome) => outcome.status === 'failed') && session.mode.failFast) {
		session.stop();
	}

	return finishHost(session, planned, startedAt, {
		status: maxStatus(outcomes.map((outcome) => outcome.status)),
		error: outcomes.find((outcome) => outcome.error)?.error,
	});
};
