/** A network interface and its addresses. */
export interface InterfaceAddresses {
	// without the `@if5` of a veth pair
	readonly name: string;
	// without the prefix length, link-local ones included
	readonly ipv4: readonly string[];
	readonly ipv6: readonly string[];
}

export interface Route {
	readonly interface: string;
	// `null` for a route straight into an interface (`default dev wg0`)
	readonly gateway: string | null;
}
