import { AsyncLocalStorage } from 'node:async_hooks';

import type { StructuredPatch } from 'diff';
import { errorText } from 'taskop-shell/errors';

import type { RunServices } from '../context/index.ts';
import type { CoreText } from '../shared/index.ts';

import type { StepResult, StepStatus } from './step.types.ts';

export const createStepResult = (status: StepStatus, diff?: StructuredPatch): StepResult => ({
	status,
	changed: status === 'changed',
	diff,
});

export const IgnoredFailure: StepResult = { status: 'failed', ignored: true, changed: false };

export interface StepOptions<Result extends StepResult> {
	name: string;
	ignoreErrors?: boolean;
	run: (stepId: number | undefined) => Promise<Result>;
	// what the step returns when `ignoreErrors` swallowed the error
	ignored: (error: unknown) => Result;
}

interface OpenStep {
	readonly stepId: number;
	// this step or one of its parents has `ignoreErrors`: a failure here is swallowed above
	readonly ignoring: boolean;
}

// The step a nested one runs inside (`remote` in `apply` of `ensure`). Async context, not a stack: steps of one task
// may run concurrently. It only finds the parent: events carry `parentStepId` and `ignored` explicitly.
const openSteps = new AsyncLocalStorage<OpenStep>();

// A step emits events only on a host: `local` in RunContext is a plain command without a step.
export const runStep = async <Result extends StepResult>(
	{ events, clock }: RunServices,
	{ name, ignoreErrors = false, run, ignored }: StepOptions<Result>,
): Promise<Result> => {
	const stepId = events.location.hostName === undefined ? undefined : events.nextStepId();
	const parent = openSteps.getStore();
	const insideIgnored = parent?.ignoring ?? false;
	const startedAt = clock.monotonic();
	const parentField = parent === undefined ? {} : { parentStepId: parent.stepId };

	const finish = (result: StepResult): void => {
		if (stepId !== undefined) {
			events.emit({
				type: 'step.finished',
				stepId,
				...parentField,
				name,
				status: result.status,
				...(result.ignored ? { ignored: true } : {}),
				...(result.diff ? { diff: result.diff } : {}),
				durationMs: clock.monotonic() - startedAt,
			});
		}
	};

	const runInside = async (): Promise<Result> => (
		stepId === undefined ? run(stepId) : openSteps.run({ stepId, ignoring: insideIgnored || ignoreErrors }, async () => run(stepId))
	);

	if (stepId !== undefined) {
		events.emit({ type: 'step.started', stepId, ...parentField, name, ...(ignoreErrors ? { ignoreErrors: true } : {}) });
	}

	try {
		const result = await runInside();

		finish(result);

		return result;
	} catch (error) {
		if (!ignoreErrors) {
			finish(insideIgnored ? IgnoredFailure : createStepResult('failed'));

			throw error;
		}

		const result = ignored(error);

		const message: CoreText = { code: 'core.log.error-ignored', params: { error: errorText(error) } };

		events.emit({ type: 'log', level: 'warn', message });
		finish(result);

		return result;
	}
};
