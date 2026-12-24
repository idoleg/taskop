/** How `op` signs in on the host: to a Connect server, or with a service account. The tokens stay in files there. */
export type OnePasswordAuth
	= { readonly kind: 'connect'; readonly connect: { readonly url: string; readonly tokenFile: string } }
		| { readonly kind: 'service-account'; readonly serviceAccount: { readonly tokenFile: string } };

export interface OpInjectArgs {
	readonly auth: OnePasswordAuth;
	readonly output: string;
	readonly mode: string;
	readonly owner?: string;
}

export interface OpRunArgs {
	readonly auth: OnePasswordAuth;
	// the env file, references only: `NAME=op://vault/item/field` per line
	readonly envFile: string;
}

export interface OpMissingReferencesArgs {
	readonly auth: OnePasswordAuth;
	readonly references: readonly string[];
}
