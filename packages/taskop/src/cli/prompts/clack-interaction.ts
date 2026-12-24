import { confirm, isCancel, multiselect, password, select, text } from '@clack/prompts';
import picocolors from 'picocolors';
import type {
	Interaction,
	InteractionRequest,
	MultiselectRequest,
	SelectOption,
	SelectRequest,
	ShownValue,
	TextRequest,
	ValuesRequest,
} from 'taskop-core/client';

import { cliText, renderText } from '../../messages/index.ts';

import { InteractionCancelledError } from './interaction-cancelled.error.ts';
import { withTransient } from './transient-prompt.ts';

export interface ClackInteractionOptions {
	// a question cancelled with Ctrl+C or Esc aborts the run, the same as Ctrl+C outside of a question
	readonly onCancel?: () => void;
}

const formatMessage = (request: InteractionRequest): string => {
	if (!request.context.reason) {
		return renderText(request.message);
	}

	return `${renderText(request.message)}\n${picocolors.dim(request.context.reason)}`;
};

const formatValueLabel = ({ label, secret }: ShownValue): string => {
	const text = renderText(label);

	if (secret) {
		return `${picocolors.bgYellow(picocolors.black(` ${text} `))} ${picocolors.dim(cliText('cli.prompt.secret-note'))}`;
	}

	return picocolors.bgCyan(picocolors.black(` ${text} `));
};

const toClackOption = <Value extends string>(option: SelectOption<Value>): { value: Value; label: string; hint?: string } => ({
	value: option.value,
	label: renderText(option.label),
	hint: option.hint === undefined ? undefined : renderText(option.hint),
});

// A label on a colored background, the value under it on a line of its own: no prefix of the host and no frame of
// clack, so a double click or a triple one takes the value as it is.
const formatValues = (request: ValuesRequest): string => {
	const values = request.values.flatMap((value) => [formatValueLabel(value), value.value, '']);

	return [`${picocolors.cyan('◆')}  ${picocolors.bold(formatMessage(request))}`, '', ...values].join('\n') + '\n';
};

// clack never removes its abort listener: given the signal of a task itself, a prompt answered long ago would close
// again when the task ends, turning raw mode off under the prompt of another host. It gets a signal of its own instead.
const withPromptSignal = async <Answer>(
	signal: AbortSignal | undefined,
	prompt: (promptSignal: AbortSignal | undefined) => Promise<Answer>,
): Promise<Answer> => {
	if (!signal) {
		return prompt(undefined);
	}

	const controller = new AbortController();
	const abort = (): void => controller.abort(signal.reason);

	if (signal.aborted) {
		abort();
	}

	signal.addEventListener('abort', abort, { once: true });

	try {
		return await prompt(controller.signal);
	} finally {
		signal.removeEventListener('abort', abort);
	}
};

/**
 * The `Interaction` of a terminal: every question of a run is a prompt of @clack/prompts.
 * A question cancelled with Ctrl+C or Esc calls `onCancel` and throws `InteractionCancelledError`; one withdrawn by
 * the signal of the request closes and rejects with the reason of the signal, without `onCancel`.
 */
export const clackInteraction = ({ onCancel }: ClackInteractionOptions = {}): Interaction => {
	const cancel = (request: InteractionRequest): never => {
		request.signal?.throwIfAborted();
		onCancel?.();

		throw new InteractionCancelledError(request.message);
	};

	return {
		isInteractive: true,

		confirm: async (request): Promise<boolean> => {
			const answer = await withPromptSignal(request.signal, async (signal) => confirm({ message: formatMessage(request), signal }));

			return isCancel(answer) ? cancel(request) : answer;
		},

		password: async (request): Promise<string> => {
			const answer = await withPromptSignal(request.signal, async (signal) => password({ message: formatMessage(request), signal }));

			return isCancel(answer) ? cancel(request) : answer;
		},

		select: async <Value extends string>(request: SelectRequest<Value>): Promise<Value> => {
			const answer = await withPromptSignal(
				request.signal,
				async (signal) => withTransient(request.transient, async (output) => select<string>({
					message: formatMessage(request),
					options: request.options.map(toClackOption),
					output,
					signal,
				})),
			);
			const chosen = request.options.find((option) => option.value === answer);

			return isCancel(answer) || !chosen ? cancel(request) : chosen.value;
		},

		multiselect: async <Value extends string>(request: MultiselectRequest<Value>): Promise<Value[]> => {
			const answer = await withPromptSignal(
				request.signal,
				async (signal) => withTransient(request.transient, async (output) => multiselect<string>({
					message: formatMessage(request),
					options: request.options.map(toClackOption),
					initialValues: [...request.initialValues ?? []],
					required: request.required ?? false,
					output,
					signal,
				})),
			);

			if (isCancel(answer)) {
				return cancel(request);
			}

			return request.options.filter((option) => answer.includes(option.value)).map((option) => option.value);
		},

		text: async (request: TextRequest): Promise<string> => {
			const { validate } = request;
			const answer = await withPromptSignal(request.signal, async (signal) => text({
				message: formatMessage(request),
				placeholder: request.placeholder,
				initialValue: request.initialValue,
				// clack passes `undefined` for an empty input
				validate: validate && ((value): string | undefined => validate(value ?? '')),
				signal,
			}));

			return isCancel(answer) ? cancel(request) : answer;
		},

		showValues: async (request): Promise<void> => {
			process.stdout.write(formatValues(request));

			return Promise.resolve();
		},
	};
};
