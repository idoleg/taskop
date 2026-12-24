import type { DeferredAction, DeferredActionContext } from '../../context/index.ts';

export interface DeferredActionDefinition<Payload> {
	name: string;
	run: (ctx: DeferredActionContext, payloads: readonly Payload[]) => Promise<void>;
}

export const defineDeferredAction = <Payload = void>(
	definition: DeferredActionDefinition<Payload>,
): DeferredAction<Payload> => definition;
