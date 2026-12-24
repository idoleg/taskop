import type { CoreText } from '../../shared/index.ts';
import type { InteractionKind } from '../events/index.ts';

import { InteractionRequiredError } from './interaction-required-error.ts';
import type { Interaction, InteractionRequest } from './interaction.types.ts';

export interface NonInteractiveOptions {
	// answer `true` to every confirmation (`--yes`): dangerous tasks and `ask(ctx).confirm` alike, so a run goes to the end
	// without questions; selects, passwords and text still need a terminal or `--var`
	yes?: boolean;
}

const reject = async (kind: InteractionKind, request: InteractionRequest, defaultHint: CoreText): Promise<never> =>
	Promise.reject(new InteractionRequiredError(kind, request, request.nonInteractiveHint ?? defaultHint));

const ConfirmHint: CoreText = { code: 'core.ask.confirm-hint', params: {} };
const SelectHint: CoreText = { code: 'core.ask.select-hint', params: {} };
const InputHint: CoreText = { code: 'core.ask.input-hint', params: {} };
const ValuesHint: CoreText = { code: 'core.ask.values-hint', params: {} };

export const nonInteractive = ({ yes = false }: NonInteractiveOptions = {}): Interaction => ({
	isInteractive: false,
	confirm: async (request) => (yes ? true : reject('confirm', request, ConfirmHint)),
	select: async (request) => reject('select', request, SelectHint),
	multiselect: async (request) => reject('multiselect', request, SelectHint),
	password: async (request) => reject('password', request, InputHint),
	text: async (request) => reject('text', request, InputHint),
	// without a terminal the output may be a file or a pipe: a secret there would outlive the run
	showValues: async (request) => reject('values', request, ValuesHint),
});
