import type { EventBus, EventListener } from '../services/index.ts';

import type { RunEvent } from './run-event.types.ts';

export type RunEventBus = EventBus<RunEvent>;
export type RunEventListener = EventListener<RunEvent>;
