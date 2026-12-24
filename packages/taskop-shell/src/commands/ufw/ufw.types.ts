export type UfwProtocol = 'tcp' | 'udp';

export type UfwPolicy = 'allow' | 'deny' | 'reject';

export type UfwDirection = 'incoming' | 'outgoing';

/** An `allow` rule of `ufw show added` in a form `ufwShowAdded` understands. */
export interface AddedRule {
	// as printed after `ufw`: `ufw delete <these>` deletes exactly this rule
	readonly arguments: readonly string[];
	readonly port: string;
	readonly proto?: UfwProtocol;
	// undefined — anywhere
	readonly from?: string;
}

export interface AddedRules {
	readonly rules: readonly AddedRule[];
	// every other rule line (`deny`, `limit`, app profiles, interfaces, comments), kept as printed
	readonly unmanaged: readonly string[];
}

/** The default policies in `/etc/default/ufw`; `undefined` — not set there, or not a policy ufw sets. */
export type UfwDefaultPolicies = Readonly<Partial<Record<UfwDirection, UfwPolicy>>>;

export interface UfwDefaultOptions {
	readonly policy: UfwPolicy;
	readonly direction: UfwDirection;
}
