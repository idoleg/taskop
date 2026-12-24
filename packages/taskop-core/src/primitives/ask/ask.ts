import type { TaskopText } from 'taskop-shell/errors';

import { assertContextActive } from '../../context/index.ts';

import type { ChangeContext } from '../../context/index.ts';
import type { SecretValue } from '../../execution/index.ts';
import type { InteractionContext, SelectOption } from '../../services/index.ts';
import { definePrimitive } from '../define-primitive.ts';
import { maskSecret } from '../secrets/index.ts';

// `message` and `nonInteractiveHint` — a string of user code as is, or a coded text of a library
export interface AskConfirmOptions {
	readonly message: TaskopText;
	// why the question is asked; by default none in a task (its id is in the context), the action name in a deferred action
	readonly reason?: string;
	// shown without a terminal instead of the question, e.g. which `--var` replaces the answer
	readonly nonInteractiveHint?: TaskopText;
}

export interface AskSelectOptions<Value extends string> extends AskConfirmOptions {
	readonly options: readonly SelectOption<Value>[];
	// erased from the terminal once answered, e.g. a step of `files.pick`
	readonly transient?: boolean;
}

export interface AskMultiselectOptions<Value extends string> extends AskSelectOptions<Value> {
	readonly initialValues?: readonly Value[];
	readonly required?: boolean;
}

export interface AskTextOptions extends AskConfirmOptions {
	readonly placeholder?: string;
	readonly initialValue?: string;
	// an error message for an unacceptable answer, `undefined` to accept it; the question is then asked again
	readonly validate?: (value: string) => string | undefined;
}

export interface AskApi {
	// `false` without a terminal: a question with a sensible default can then be skipped instead of failing
	readonly isInteractive: boolean;
	confirm: (options: AskConfirmOptions) => Promise<boolean>;
	// hidden input; the answer is masked in every event and error from then on
	password: (options: AskConfirmOptions) => Promise<SecretValue>;
	select: <Value extends string>(options: AskSelectOptions<Value>) => Promise<Value>;
	multiselect: <Value extends string>(options: AskMultiselectOptions<Value>) => Promise<Value[]>;
	// a single line, unlike `password` shown and not masked
	text: (options: AskTextOptions) => Promise<string>;
}

// Questions from a task go through the same Interaction port as the core's own: one at a time,
// with `interaction.*` events, and `InteractionRequiredError` with the hint when there is no terminal.
// `ctx.signal` goes with every question: Ctrl+C or the end of the task withdraws it, queued or open.
export const ask = definePrimitive((ctx: ChangeContext, { interaction }): AskApi => {
	// every question starts here: a kept `ask(ctx)` must not ask after the task has finished
	const context = (reason: string | undefined): InteractionContext => {
		assertContextActive(ctx);

		if (ctx.kind === 'task') {
			// an empty reason is none
			return { hostName: ctx.host.name, taskId: ctx.taskId, reason: reason === '' ? undefined : reason };
		}

		// a deferred action has no task id in the context: its name tells where the question comes from
		return { hostName: ctx.host.name, reason: reason ?? ctx.actionName };
	};

	return {
		isInteractive: interaction.isInteractive,
		confirm: async ({ reason, ...options }) => interaction.confirm({ ...options, context: context(reason), signal: ctx.signal }),
		password: async ({ reason, ...options }) =>
			maskSecret(ctx, await interaction.password({ ...options, context: context(reason), signal: ctx.signal })),
		select: async ({ reason, ...options }) => interaction.select({ ...options, context: context(reason), signal: ctx.signal }),
		multiselect: async ({ reason, ...options }) =>
			interaction.multiselect({ ...options, context: context(reason), signal: ctx.signal }),
		text: async ({ reason, ...options }) => interaction.text({ ...options, context: context(reason), signal: ctx.signal }),
	};
});
