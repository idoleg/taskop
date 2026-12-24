export interface ComposeProject {
	readonly projectDirectory: string;
	// relative to `projectDirectory`; compose looks for `compose.yml` by default
	readonly files?: readonly string[];
	// the order matters: a later file overrides an earlier one
	readonly envFiles?: readonly string[];
}

/** `--pull`; without it — the default of compose, `missing`. */
export type ComposePull = 'always' | 'missing' | 'never';

export interface ComposeUpArgs extends ComposeProject {
	readonly services?: readonly string[];
	readonly pull?: ComposePull;
	// `--wait`; a number of seconds is `--wait-timeout`, `0` — no timeout
	readonly waitSeconds?: number;
}

export interface ComposeServicesArgs extends ComposeProject {
	readonly services: readonly string[];
}

export type ComposeResourceKind = 'container' | 'image' | 'network' | 'volume';

export type ComposeChangeAction = 'create' | 'pull' | 'recreate' | 'remove' | 'start';

/** What `docker compose up --dry-run` would do to a resource. */
export interface DryRunChange {
	readonly kind: ComposeResourceKind;
	// a container or network name, an image reference
	readonly name: string;
	readonly action: ComposeChangeAction;
}

/** The plan of a dry run, or the last line of its error (no compose file, an invalid one). */
export type DryRun = { readonly changes: DryRunChange[] } | { readonly error: string };

/** A container of a compose project. */
export interface ComposeContainer {
	// without the leading `/`
	readonly name: string;
	readonly service: string;
	// `com.docker.compose.config-hash`; compares with `config --hash`
	readonly configHash: string;
	// the id of the image it runs
	readonly imageId: string;
	// the image reference of the service, `registry.example.com/app/api:latest`
	readonly reference: string;
}

/** An image of a project: the digest of its tag in the registry and the digests it was pulled with. */
export interface RegistryImage {
	readonly image: string;
	// empty — the registry didn't answer (no access, no network, no such tag)
	readonly registryDigest: string;
	readonly pulledDigests: readonly string[];
}

/** `docker compose exec -T` in the running container of a service. */
export interface ComposeExecArgs extends ComposeProject {
	readonly service: string;
	// the command and its arguments, as argv
	readonly command: readonly string[];
	readonly user?: string;
	// `-e NAME=value`: visible in argv, so no secrets here
	readonly env?: Readonly<Record<string, string>>;
	// read from stdin inside the container before the command: needs `sh` in the image
	readonly secretEnvNames?: readonly string[];
}
