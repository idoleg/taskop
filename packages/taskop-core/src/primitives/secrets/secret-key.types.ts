import type { AnyContext } from '../../context/index.ts';
import type { SecretValue } from '../../execution/index.ts';

// A key of a local secrets source: the value is read on the client, in the `taskop` process.
export interface LocalSecretKey {
	// for error messages, e.g. 'env:REGISTRY_DEPLOY_TOKEN'
	readonly label: string;
	read: (ctx: AnyContext) => Promise<SecretValue>;
}
