import type { InteractionKind } from '../events/index.ts';

import type { Interaction, InteractionRequest, MultiselectRequest, SelectRequest, TextRequest } from './interaction.types.ts';

export interface ConfirmAnswer {
	readonly kind: 'confirm';
	readonly answer: boolean;
}

export interface PasswordAnswer {
	readonly kind: 'password';
	readonly answer: string;
}

export interface SelectAnswer {
	readonly kind: 'select';
	readonly answer: string;
}

export interface MultiselectAnswer {
	readonly kind: 'multiselect';
	readonly answer: readonly string[];
}

export interface TextAnswer {
	readonly kind: 'text';
	readonly answer: string;
}

export type ScriptedAnswer = ConfirmAnswer | MultiselectAnswer | PasswordAnswer | SelectAnswer | TextAnswer;

export interface RecordedRequest {
	readonly kind: InteractionKind;
	readonly request: InteractionRequest;
	// the scripted answer it took; absent when the answers ran out
	readonly answer?: ScriptedAnswer['answer'];
}

export interface ScriptedInteraction extends Interaction {
	readonly requests: readonly RecordedRequest[];
	readonly remainingAnswers: () => number;
}

export interface ScriptedInteractionOptions {
	isInteractive?: boolean;
}

const quoteMessage = ({ message }: InteractionRequest): string => JSON.stringify(message);

// Answers are consumed in order; an unexpected request fails the test instead of hanging it.
export const scriptedInteraction = (
	answers: readonly ScriptedAnswer[],
	{ isInteractive = true }: ScriptedInteractionOptions = {},
): ScriptedInteraction => {
	const pending = [...answers];
	const requests: RecordedRequest[] = [];

	const takeAnswer = <Answer extends ScriptedAnswer>(kind: Answer['kind'], request: InteractionRequest): Answer => {
		const next = pending.shift();

		requests.push({ kind, request, ...(next ? { answer: next.answer } : {}) });

		if (!next) {
			throw new Error(`scriptedInteraction: no answer for the ${kind} request ${quoteMessage(request)}`);
		}

		if (next.kind !== kind) {
			throw new Error(`scriptedInteraction: expected a ${next.kind} request, got ${kind} ${quoteMessage(request)}`);
		}

		return next as Answer;
	};

	const select = <Value extends string>(request: SelectRequest<Value>): Value => {
		const { answer } = takeAnswer<SelectAnswer>('select', request);
		const option = request.options.find((item) => item.value === answer);

		if (!option) {
			throw new Error(`scriptedInteraction: "${answer}" is not an option of ${quoteMessage(request)}`);
		}

		return option.value;
	};

	const multiselect = <Value extends string>(request: MultiselectRequest<Value>): Value[] => {
		const { answer } = takeAnswer<MultiselectAnswer>('multiselect', request);

		return answer.map((value) => {
			const option = request.options.find((item) => item.value === value);

			if (!option) {
				throw new Error(`scriptedInteraction: "${value}" is not an option of ${quoteMessage(request)}`);
			}

			return option.value;
		});
	};

	// a terminal would ask again, a script has no second answer
	const text = (request: TextRequest): string => {
		const { answer } = takeAnswer<TextAnswer>('text', request);
		const error = request.validate?.(answer);

		if (error !== undefined) {
			throw new Error(`scriptedInteraction: the answer "${answer}" to ${quoteMessage(request)} failed the check: ${error}`);
		}

		return answer;
	};

	return {
		isInteractive,
		requests,
		remainingAnswers: () => pending.length,
		confirm: async (request) => Promise.resolve(takeAnswer<ConfirmAnswer>('confirm', request).answer),
		password: async (request) => Promise.resolve(takeAnswer<PasswordAnswer>('password', request).answer),
		select: async (request) => Promise.resolve(select(request)),
		multiselect: async (request) => Promise.resolve(multiselect(request)),
		text: async (request) => Promise.resolve(text(request)),
		// nothing to answer: recorded with the values, so a test sees what was shown, and no scripted answer is taken
		showValues: async (request): Promise<void> => {
			requests.push({ kind: 'values', request });

			return Promise.resolve();
		},
	};
};
