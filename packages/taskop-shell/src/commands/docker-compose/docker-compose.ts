import { Type } from 'typebox';

import { outputLines, parseJson, parseRows } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

import type {
	ComposeChangeAction,
	ComposeContainer,
	ComposeExecArgs,
	ComposeProject,
	ComposeResourceKind,
	ComposeServicesArgs,
	ComposeUpArgs,
	DryRun,
	DryRunChange,
	RegistryImage,
} from './docker-compose.types.ts';
import { composeCommand, envArguments, withSecretEnv } from './docker-compose.utils.ts';

// Every compose script begins with `cd <project> && docker compose <files>`, the subcommand comes after the files:
// `matches(command)` can't tell these commands apart, `matches(command, args)` can.
const ComposeSignature = 'cd';

// any failure of compose is the error of the plan; 126 and 127 — no docker at all
const ComposeFailures = Array.from({ length: 126 }, (_, code) => code);

const waitArguments = (waitSeconds: number | undefined): string[] => {
	if (waitSeconds === undefined) {
		return [];
	}

	if (waitSeconds > 0) {
		return ['--wait', '--wait-timeout', String(waitSeconds)];
	}

	return ['--wait'];
};

const serviceArguments = (services: readonly string[]): string[] => (services.length === 0 ? [] : ['--', ...services]);

const upArguments = ({ pull, waitSeconds, services = [] }: Pick<ComposeUpArgs, 'pull' | 'services' | 'waitSeconds'>): string[] => [
	...(pull ? ['--pull', pull] : []),
	...waitArguments(waitSeconds),
	...serviceArguments(services),
];

// `up` prints container events to stderr; "Running" alone means everything was already up to date.
const ChangedContainerPattern = /\b(Created|Recreated|Started)\b/;

/**
 * `up -d --remove-orphans`; the result says whether compose created, recreated or started a container.
 * `--quiet-pull`: the progress of every layer goes to stderr and would bury the reason of a failure in its error.
 */
export const dockerComposeUp = defineCommand({
	name: 'docker compose up',
	readOnly: false,
	signature: ComposeSignature,
	build: (args: ComposeUpArgs) => rawShell`${composeCommand(args)} up -d --remove-orphans --quiet-pull ${upArguments(args)}`,
	parse: ({ stdout, stderr }): boolean => ChangedContainerPattern.test(`${stdout}\n${stderr}`),
});

const ResourceKinds: Readonly<Record<string, ComposeResourceKind>> = {
	Container: 'container',
	Image: 'image',
	Network: 'network',
	Volume: 'volume',
};

// `Container app-db-1 Recreated`; older compose prefixes `✔ DRY-RUN MODE - ` and appends the time.
const EventPattern = /\b(Container|Image|Network|Volume)\s+(\S+)\s+([A-Z][a-z]+)\b/;

// compose starts a recreated container under a temporary name, `dfbe1f793b35_demo-api-1`: not a resource of its own
const TemporaryNamePattern = /^[0-9a-f]{12}_/;

// The strongest event of a resource decides: `Recreate` is followed by `Started`, which alone means a stopped container.
const ActionEvents: readonly (readonly [ComposeChangeAction, readonly string[]])[] = [
	['remove', ['Removing', 'Removed']],
	['recreate', ['Recreate', 'Recreated']],
	['create', ['Creating', 'Created']],
	['start', ['Starting', 'Started']],
	['pull', ['Pulling', 'Pulled']],
];

// `Running` and the like mean nothing changes; resources keep the order of their first event.
const parseDryRunEvents = (output: string): DryRunChange[] => {
	const resources = new Map<string, { kind: ComposeResourceKind; name: string; events: Set<string> }>();

	outputLines(output)
		.map((line) => EventPattern.exec(line))
		.forEach((match) => {
			if (!match || TemporaryNamePattern.test(match[2])) {
				return;
			}

			const [, kindLabel, name, event] = match;
			const key = `${kindLabel} ${name}`;
			const resource = resources.get(key) ?? { kind: ResourceKinds[kindLabel], name, events: new Set<string>() };

			resource.events.add(event);
			resources.set(key, resource);
		});

	return [...resources.values()].flatMap(({ kind, name, events }) => {
		const action = ActionEvents.find(([, names]) => names.some((event) => events.has(event)))?.[0];

		return action ? [{ kind, name, action }] : [];
	});
};

/**
 * What `up` would do: nothing is pulled, created or started, and there is nothing to wait for. The events go to stderr.
 * A failed dry run (no compose file, an invalid one) is not an error: the plan is unknown, its error says why.
 */
export const dockerComposeDryRun = defineCommand({
	name: 'docker compose up --dry-run',
	readOnly: true,
	signature: ComposeSignature,
	exitCodes: ComposeFailures,
	build: (args: Omit<ComposeUpArgs, 'waitSeconds'>) => (
		rawShell`${composeCommand(args)} --dry-run up -d --remove-orphans ${upArguments(args)}`
	),
	parse: ({ stdout, stderr, exitCode }): DryRun => (
		exitCode === 0
			? { changes: parseDryRunEvents(`${stdout}\n${stderr}`) }
			: { error: outputLines(stderr).at(-1)?.trim() ?? `exit code ${exitCode}` }
	),
});

/** The config hash of every service: what `com.docker.compose.config-hash` of its container should be. */
export const dockerComposeConfigHashes = defineCommand({
	name: 'docker compose config --hash',
	readOnly: true,
	signature: ComposeSignature,
	// prints only hashes: `config` without `--hash` would print the environment, secrets included
	build: (project: ComposeProject) => rawShell`${composeCommand(project)} config --hash '*'`,
	parse: ({ stdout }): Map<string, string> => new Map(
		parseRows(stdout, ['service', 'hash'], { separator: 'whitespace' })
			.map(({ service, hash }) => [service, hash]),
	),
});

// Labels and ids only: `{{json .}}` holds `Env`, secrets included.
const ContainerFormat = '{"Name":{{json .Name}},"Image":{{json .Image}},"Reference":{{json .Config.Image}},'
	+ '"Service":{{json (index .Config.Labels "com.docker.compose.service")}},'
	+ '"ConfigHash":{{json (index .Config.Labels "com.docker.compose.config-hash")}}}';

const InspectedContainer = Type.Object({
	Name: Type.String(),
	Image: Type.String(),
	Reference: Type.String(),
	Service: Type.String(),
	ConfigHash: Type.String(),
});

/** Every container of the project, stopped ones too. */
export const dockerComposeContainers = defineCommand({
	name: 'docker compose containers',
	readOnly: true,
	signature: 'ids=$(cd',
	build: (project: ComposeProject) => rawShell`ids=$(${composeCommand(project)} ps -a -q)
[ -n "$ids" ] || exit 0
docker inspect --format ${ContainerFormat} -- $ids`,
	parse: ({ stdout }): ComposeContainer[] => (
		parseJson(stdout, InspectedContainer, { lines: true })
			.map(({ Name, Image, Reference, Service, ConfigHash }) => ({
				name: Name.replace(/^\//, ''),
				service: Service,
				configHash: ConfigHash,
				imageId: Image,
				reference: Reference,
			}))
	),
});

/** What every image reference points to now; `null` — no such image on the host. */
export const dockerImageIds = defineCommand({
	name: 'docker image ids',
	readOnly: true,
	signature: 'for reference in',
	build: (references: readonly string[]) => rawShell`for reference in ${references}; do
	printf '%s\\t%s\\n' "$reference" "$(docker image inspect --format '{{.Id}}' -- "$reference" 2>/dev/null || true)"
done`,
	parse: ({ stdout }): Map<string, string | null> => new Map(
		parseRows(stdout, ['reference', 'id'])
			.map(({ reference, id }) => [reference, id.trim() === '' ? null : id.trim()]),
	),
});

// `app/api@sha256:…` → `sha256:…`
const digestOf = (repoDigest: string): string => repoDigest.slice(repoDigest.lastIndexOf('@') + 1);

/**
 * Registry digest of every image in the project, without pulling (buildx's `imagetools`: one request for
 * the manifest), next to `RepoDigests` — the digests the local image was pulled with. For a multi-platform image both
 * are the digest of the index, with the classic image store and with containerd alike.
 */
export const dockerRegistryImages = defineCommand({
	name: 'docker registry images',
	readOnly: true,
	signature: ComposeSignature,
	build: (project: ComposeProject) => rawShell`${composeCommand(project)} config --images \
| sort -u | while read -r image; do
	registry=$(docker buildx imagetools inspect --format '{{.Manifest.Digest}}' -- "$image" 2>/dev/null || true)
	pulled=$(docker image inspect --format '{{range .RepoDigests}}{{.}} {{end}}' -- "$image" 2>/dev/null || true)
	printf '%s\\t%s\\t%s\\n' "$image" "$registry" "$pulled"
done`,
	parse: ({ stdout }): RegistryImage[] => (
		parseRows(stdout, ['image', 'registry', 'pulled'])
			.map(({ image, registry, pulled }) => ({
				image,
				registryDigest: registry.trim(),
				pulledDigests: pulled.split(/\s+/).filter((repoDigest) => repoDigest !== '').map(digestOf),
			}))
	),
});

/** Restarts the containers of the services, every service of the project when `services` is empty; never recreates them. */
export const dockerComposeRestart = defineCommand({
	name: 'docker compose restart',
	readOnly: false,
	signature: ComposeSignature,
	build: (args: ComposeServicesArgs) => rawShell`${composeCommand(args)} restart ${serviceArguments(args.services)}`,
});

/** Validates the project: a broken compose file or a missing env file fails it. */
export const dockerComposeConfig = defineCommand({
	name: 'docker compose config -q',
	readOnly: true,
	signature: ComposeSignature,
	build: (project: ComposeProject) => rawShell`${composeCommand(project)} config -q`,
});

/** A command in the running container of a service; stdin of `exec` is attached, `-T` only turns off the terminal. */
export const dockerComposeExec = defineCommand({
	name: 'docker compose exec',
	readOnly: false,
	signature: ComposeSignature,
	build: ({ service, command, user, env = {}, secretEnvNames = [], ...project }: ComposeExecArgs) => {
		const execArguments = [
			'-T',
			...(user ? ['--user', user] : []),
			...envArguments(env),
			'--',
			service,
			...withSecretEnv(secretEnvNames, command),
		];

		return rawShell`${composeCommand(project)} exec ${execArguments}`;
	},
});
