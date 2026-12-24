import { TaskopError } from 'taskop-shell/errors';
import type { TaskopText } from 'taskop-shell/errors';

import type { CoreThrownErrorDetails } from '../../shared/index.ts';
import type { InteractionKind } from '../events/index.ts';

import type { InteractionRequest } from './interaction.types.ts';

/** A question or a secret to show, but the run is not interactive: `hint` says what replaces the answer. */
export class InteractionRequiredError
	extends TaskopError<'core.interaction.required', CoreThrownErrorDetails['core.interaction.required']> {
	readonly kind: InteractionKind;
	readonly request: InteractionRequest;

	public constructor(kind: InteractionKind, request: InteractionRequest, hint: TaskopText) {
		const { hostName, taskId, reason } = request.context;

		super('core.interaction.required', { kind, message: request.message, reason, hostName, taskId, hint });
		this.kind = kind;
		this.request = request;
	}
}
