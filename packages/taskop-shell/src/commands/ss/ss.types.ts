/** A TCP socket in LISTEN. */
export interface ListeningSocket {
	// without brackets and the interface: '0.0.0.0', '::', '127.0.0.53', '*'
	readonly address: string;
	readonly port: number;
}
