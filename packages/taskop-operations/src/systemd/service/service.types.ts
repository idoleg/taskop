export type ServiceState = 'started' | 'stopped';

export interface DesiredServiceState {
	readonly enabled?: boolean;
	readonly state?: ServiceState;
	// `true` — `mask`: unlike a disabled unit, it can't be started by D-Bus or a dependency (`bluetooth`);
	// `enabled` and `state` are ignored then. `false` — unmask before applying them.
	readonly masked?: boolean;
}

export interface ServiceOptions extends DesiredServiceState {
	readonly name: string;
}
