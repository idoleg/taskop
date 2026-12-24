import type { DeferredAction } from './context.types.ts';

export interface DeferredRequest {
	readonly action: DeferredAction<unknown>;
	readonly payloads: readonly unknown[];
	readonly taskIds: readonly string[];
}

export interface DeferredQueue {
	// `true` — the first request of this action on the host
	request: (action: DeferredAction<unknown>, taskId: string, payload?: { readonly value: unknown }) => boolean;
	// in the order of the first request; every action once, with all its payloads
	requests: () => readonly DeferredRequest[];
}

interface MutableRequest {
	readonly action: DeferredAction<unknown>;
	readonly payloads: unknown[];
	readonly taskIds: string[];
}

export const createDeferredQueue = (): DeferredQueue => {
	const requests = new Map<DeferredAction<unknown>, MutableRequest>();

	return {
		request: (action, taskId, payload): boolean => {
			const existing = requests.get(action);
			const entry = existing ?? { action, payloads: [], taskIds: [] };

			if (payload) {
				entry.payloads.push(payload.value);
			}

			if (!entry.taskIds.includes(taskId)) {
				entry.taskIds.push(taskId);
			}

			requests.set(action, entry);

			return existing === undefined;
		},
		requests: () =>
			[...requests.values()].map((entry) => ({
				action: entry.action,
				payloads: [...entry.payloads],
				taskIds: [...entry.taskIds],
			})),
	};
};
