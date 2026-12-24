export interface CertificateAddress {
	readonly port: number;
	// where to connect from the host; '127.0.0.1' by default
	readonly host?: string;
	// SNI; `host` by default
	readonly serverName?: string;
}

export interface CertificateExpiry {
	readonly expiresAt: Date;
}
