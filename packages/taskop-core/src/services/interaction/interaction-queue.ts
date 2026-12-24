import type { EventSink, InteractionEvent, InteractionKind } from '../events/index.ts';

import type { Interaction, InteractionRequest } from './interaction.types.ts';

export interface InteractionQueueOptions {
	interaction: Interaction;
	bus: EventSink<InteractionEvent>;
}

// Requests from parallel hosts are asked one at a time, so a frontend never shows two dialogs at once.
// A request whose signal aborted while it waited (Ctrl+C, the end of its task) is dropped when its turn comes.
export const createInteractionQueue = ({ interaction, bus }: InteractionQueueOptions): Interaction => {
	let lastRequestId = 0;
	let queueTail: Promise<unknown> = Promise.resolve();

	const enqueue = async <Answer>(kind: InteractionKind, request: InteractionRequest, ask: () => Promise<Answer>): Promise<Answer> => {
		const answer = queueTail
			.then(async () => {
				request.signal?.throwIfAborted();
				lastRequestId += 1;

				const requestId = lastRequestId;

				bus.emit({
					type: 'interaction.requested',
					requestId,
					kind,
					message: request.message,
					reason: request.context.reason,
					hostName: request.context.hostName,
					taskId: request.context.taskId,
				});

				try {
					return await ask();
				} finally {
					bus.emit({ type: 'interaction.resolved', requestId });
				}
			});

		queueTail = answer.catch(() => undefined);

		return answer;
	};

	return {
		isInteractive: interaction.isInteractive,
		confirm: async (request) => enqueue('confirm', request, async () => interaction.confirm(request)),
		select: async (request) => enqueue('select', request, async () => interaction.select(request)),
		multiselect: async (request) => enqueue('multiselect', request, async () => interaction.multiselect(request)),
		password: async (request) => enqueue('password', request, async () => interaction.password(request)),
		text: async (request) => enqueue('text', request, async () => interaction.text(request)),
		// the event has only `message`: the values reach the bus through `log.values`, the secret ones masked
		showValues: async (request) => enqueue('values', request, async () => interaction.showValues(request)),
	};
};
