import { createCounter, createEventScope, createMemoStore, SingleConnection } from '../services/index.ts';
import type {
	Clock,
	Counter,
	EventLocation,
	EventSink,
	HostConnections,
	Interaction,
	MemoStore,
	ScopedEvent,
	SecretMasker,
	Transport,
} from '../services/index.ts';

import { createAbandonedWork } from './abandoned-work.ts';
import type { AbandonedWork } from './abandoned-work.ts';
import { createDeferredQueue } from './deferred-queue.ts';
import type { DeferredQueue } from './deferred-queue.ts';
import type { HostServices, RunServices } from './services.types.ts';

export interface RunResourcesOptions {
	// the bus of the run; contexts only emit into it
	bus: EventSink<ScopedEvent>;
	clock: Clock;
	masker: SecretMasker;
	// already wrapped in the interaction queue
	interaction: Interaction;
	localTransport: Transport;
	rootDirectory: string;
}

// Lives for the whole run and is shared by the services of every context.
export interface RunResources {
	readonly bus: EventSink<ScopedEvent>;
	readonly clock: Clock;
	readonly masker: SecretMasker;
	readonly interaction: Interaction;
	readonly localTransport: Transport;
	readonly rootDirectory: string;
	readonly runMemo: MemoStore;
	readonly commandIds: Counter;
	readonly abandonedWork: AbandonedWork;
}

// Lives while the run works with one host.
export interface HostResources {
	readonly transport: Transport;
	// the other connection of a `--bootstrap` run the transport can move to
	readonly connections: HostConnections;
	readonly hostMemo: MemoStore;
	readonly deferred: DeferredQueue;
}

export const createRunResources = (options: RunResourcesOptions): RunResources => ({
	...options,
	runMemo: createMemoStore(),
	commandIds: createCounter(),
	abandonedWork: createAbandonedWork(options.bus),
});

export const createHostResources = (transport: Transport, connections: HostConnections = SingleConnection): HostResources => ({
	transport,
	connections,
	hostMemo: createMemoStore(),
	deferred: createDeferredQueue(),
});

export const createRunServices = (run: RunResources, location: EventLocation = {}): RunServices => ({
	clock: run.clock,
	masker: run.masker,
	interaction: run.interaction,
	runMemo: run.runMemo,
	localTransport: run.localTransport,
	rootDirectory: run.rootDirectory,
	events: createEventScope({ bus: run.bus, location, commandIds: run.commandIds }),
	abandonedWork: run.abandonedWork,
});

// A new event scope per context, so step ids start from 1 in every task.
export const createHostServices = (run: RunResources, host: HostResources, location: EventLocation): HostServices => ({
	...createRunServices(run, location),
	...host,
});
