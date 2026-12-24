import { assertHostContext } from '../../context/index.ts';

import type { DeferredAction, HostServices, TaskContext } from '../../context/index.ts';
import { definePrimitiveFunction } from '../define-primitive.ts';

type PayloadArguments<Payload> = [Payload] extends [void] ? [] : [payload: Payload];

// Runs the action once at the end of the work with the host, with every payload collected in the run.
export const defer = definePrimitiveFunction(<Payload>(
	ctx: TaskContext,
	{ deferred, events }: HostServices,
	action: DeferredAction<Payload>,
	...payload: PayloadArguments<Payload>
): void => {
	assertHostContext(ctx, 'defer');

	const isFirstRequest = deferred.request(
		action as DeferredAction<unknown>,
		ctx.taskId,
		payload.length > 0 ? { value: payload[0] } : undefined,
	);

	if (isFirstRequest) {
		events.emit({ type: 'deferred.requested', actionName: action.name });
	}
});
