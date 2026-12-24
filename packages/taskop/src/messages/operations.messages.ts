import { formatBytes } from 'taskop-core/client';
import type { ComposeChangeAction, ComposeChangeReason, ComposeResourceKind, OperationsCodes } from 'taskop-operations';

import { formatNames } from './format-list.ts';
import { labelOf } from './label-of.ts';
import type { MessageCatalog } from './messages.types.ts';

const ChangeActions: Record<ComposeChangeAction, string> = {
	create: 'create',
	pull: 'pull',
	recreate: 'recreate',
	remove: 'remove',
	start: 'start',
};

const ResourceKinds: Record<ComposeResourceKind, string> = {
	container: 'container',
	image: 'image',
	network: 'network',
	volume: 'volume',
};

const ChangeReasons: Record<ComposeChangeReason, string> = {
	config: 'config or env of the service',
	image: 'image',
	registry: 'newer image in the registry',
};

// foreign text, the stderr of a program, that may be empty
const foreign = (detail: string): string => (detail === '' ? 'no error message' : detail);

const listed = (lines: readonly string[]): string => lines.map((line) => `- ${line}`).join('\n');

/** The texts of the codes of `taskop-operations`: errors, log messages, the plan table of compose, options of `file.pick`. */
export const OperationsMessages: MessageCatalog<OperationsCodes> = {
	//// apt, hostname, sysctl, user

	'operations.apt.invalid-repository-name': ({ name, pattern }) => (
		`apt: the repository name «${name}» must fit a file name: ${pattern}`
	),
	'operations.hostname.invalid-name': ({ name }) => (
		`hostname: invalid host name «${name}» — Latin letters, digits and inner hyphens, up to 63 characters`
	),
	'operations.sysctl.invalid-file-name': ({ name }) => (
		`sysctl: invalid file name ${JSON.stringify(name)} — only letters, digits, '.', '_' and '-'`
	),
	'operations.sysctl.empty-values': ({ name }) => `sysctl ${name}: empty values — to remove the file, use file.removed`,
	'operations.sysctl.invalid-keys': ({ name, keys }) => `sysctl ${name}: invalid keys: ${keys.join(', ')}`,
	'operations.sysctl.multiline': ({ name, keys, comment }) => {
		const where = comment ? [...keys, 'comment'] : keys;

		return `sysctl ${name}: a line break in a value or the comment: ${where.join(', ')}`;
	},
	'operations.user.invalid-name': ({ name }) => `user: invalid user name ${JSON.stringify(name)}`,
	'operations.user.invalid-keys': ({ problems }, render) => (
		`user: authorizedKeys holds lines that are not public OpenSSH keys:\n${listed(problems.map(render))}`
	),
	'operations.user.key-private': ({ position }) => (
		`key #${position}: looks like a private key — a public one is needed (the content of .pub)`
	),
	'operations.user.key-multiline': ({ position }) => (
		`key #${position}: a line break inside — one line of authorized_keys per key`
	),
	'operations.user.key-not-a-line': ({ position }) => (
		`key #${position}: not an authorized_keys line: expected \`[options] type key [comment]\`, `
		+ 'the type — ssh-ed25519, ssh-rsa, ecdsa-sha2-…, sk-…'
	),
	'operations.user.key-broken': ({ position, type }) => (
		`key #${position}: the ${type} key is broken: its base64 does not decode to a key of this type (cut off when copied?)`
	),

	//// archive

	'operations.archive.size': ({ path, bytes }) => `Size of ${path}: ${formatBytes(bytes)}`,
	'operations.archive.content-hash': ({ path, files, sha256 }) => `Content of ${path}: ${files} files, sha256 ${sha256}`,

	//// docker

	'operations.docker.invalid-env-names': ({ owner, names }) => (
		`${owner}: invalid names of environment variables: ${formatNames(names)}`
	),
	'operations.docker.unquotable-env-values': ({ names }) => (
		`composeEnvFile: the values of ${formatNames(names)} contain ' or a line break — they can't be written to an env file of compose`
	),
	'operations.docker.secret-env-without-command': () => (
		'docker run: secretEnv needs command — the CMD of the image can\'t be run through sh -c'
	),
	'operations.docker.empty-exec-command': ({ service }) => `docker compose exec ${service}: empty command`,
	'operations.docker.multiline-secret-env': () => 'docker: a value of secretEnv can\'t contain a line break',
	'operations.docker.compose-plan-failed': ({ projectDirectory, detail }) => (
		`docker compose up --dry-run ${projectDirectory}: ${foreign(detail)}`
	),
	'operations.docker.local-not-running': () => 'Local docker is not running — start Docker Desktop or dockerd',
	'operations.docker.multiline-login-user': () => 'docker login: the username can\'t contain a line break',
	'operations.docker.dry-run-failed': ({ detail }) => (
		`docker compose up --dry-run failed, the plan is unknown: ${foreign(detail)}`
	),
	'operations.docker.registry-unchecked': ({ images }) => (
		`Failed to get the digests from the registry, the plan may miss a new image: ${images.join(', ')}`
	),
	'operations.docker.compose-plan-title': ({ projectDirectory }) => `Plan of docker compose ${projectDirectory}`,
	'operations.docker.column-action': () => 'Action',
	'operations.docker.column-kind': () => 'What',
	'operations.docker.column-name': () => 'Name',
	'operations.docker.column-reasons': () => 'Why',
	'operations.docker.change-action': ({ action }) => labelOf(ChangeActions, action),
	'operations.docker.change-kind': ({ kind }) => labelOf(ResourceKinds, kind),
	'operations.docker.change-reasons': ({ reasons }) => (
		reasons.length === 0 ? 'not visible (a dependency?)' : reasons.map((reason) => labelOf(ChangeReasons, reason)).join(', ')
	),

	//// file

	'operations.file.not-found': ({ path, operation }) => `${path} does not exist: ${operation} changes only an existing file`,
	'operations.file.not-directory': ({ path }) => `${path} exists, but is not a directory`,
	'operations.file.tree-outside-paths': ({ paths }) => (
		`file.tree: a generated file must have a relative path inside the tree: ${paths.join(', ')}`
	),
	'operations.file.tree-duplicate-paths': ({ paths }) => (
		`file.tree: a generated file is the same as a local or another generated one: ${paths.join(', ')}`
	),
	'operations.file.pick-relative-root': ({ root }) => `file.pick: root must be an absolute path, not «${root}»`,
	'operations.file.pick-unreadable-root': ({ root, detail }) => `file.pick: failed to read ${root}: ${foreign(detail)}`,
	'operations.file.pick-nothing': ({ root }) => `file.pick: no suitable file in ${root}`,
	'operations.file.pick-outside-root': ({ path, root }) => `file.pick: ${path} is outside ${root}`,
	'operations.file.pick-unreadable': ({ directory, detail }) => `Failed to read ${directory}: ${foreign(detail)}`,
	'operations.file.pick-up': () => 'one level up',
	'operations.file.pick-here': () => '✓ Choose this folder',
	'operations.file.pick-symlink': ({ modifiedAt }) => `symlink · ${modifiedAt}`,
	'operations.file.block-invalid-name': ({ name }) => (
		`file.block: the name of a block must be a non-empty string without line breaks: ${JSON.stringify(name)}`
	),
	'operations.file.block-invalid-comment': ({ comment }) => (
		`file.block: comment must be a non-empty string without line breaks: ${JSON.stringify(comment)}`
	),
	'operations.file.block-end-without-begin': ({ path, begin, end }) => `${path}: «${end}» without «${begin}» — fix the file by hand`,
	'operations.file.block-begin-without-end': ({ path, begin, end }) => `${path}: «${begin}» without «${end}» — fix the file by hand`,
	'operations.file.block-content-markers': ({ name }) => `file.block ${name}: the content of the block can't contain its markers`,

	//// Secrets

	'operations.env-secrets.missing': ({ name, variables }) => `${name}: environment variables are not set: ${variables.join(', ')}`,
	'operations.env-secrets.declared-late': ({ name, variable }) => (
		`${name}: the key ${variable} was declared after the secrets were loaded`
	),
	'operations.one-password.missing-value': ({ reference }) => `No value for the reference ${reference}`,
	'operations.one-password.not-signed-in': ({ name, detail }) => `${name}: op is not signed in — ${foreign(detail)}`,
	'operations.one-password.read-failed': ({ reference, detail }) => `key ${reference}: ${foreign(detail)}`,
	'operations.one-password.load-failed': ({ name, failures }, render) => (
		`${name}: failed to load the secrets:\n${listed(failures.map(render))}`
	),
	'operations.one-password.declared-late': ({ name, reference }) => (
		`${name}: ${reference} was declared after the secrets were loaded — declare keys and templates on import`
	),
	'operations.one-password.undeclared-template': ({ name, path }) => `${name}: the template ${path} was not declared with .template()`,
	'operations.one-password.op-missing': ({ name, hostName }) => `${name}: op is not installed on ${hostName}`,
	'operations.one-password.token-unreadable': ({ name, path, hostName }) => `${name}: the token ${path} is not readable on ${hostName}`,
	'operations.one-password.connect-unreachable': ({ name, url, hostName, detail }) => (
		`${name}: Connect ${url} does not answer on ${hostName} — ${foreign(detail)}`
	),
	'operations.one-password.remote-not-signed-in': ({ name, hostName, detail }) => (
		`${name}: op is not signed in on ${hostName} — ${foreign(detail)}`
	),
	'operations.one-password.unreadable-keys': ({ name, hostName, references }) => (
		`${name}: keys not readable on ${hostName}:\n${listed(references)}`
	),

	//// ufw, wait

	'operations.ufw.unmanaged-rule': ({ line }) => `ufw: a rule ufw.rules does not understand, left as is: ${line}`,
	'operations.ufw.protected-rule': ({ port, rule }) => `ufw: an extra rule opens the connection port ${port}, not deleted: ${rule}`,
	'operations.wait.timeout': ({ description, attempts }) => (
		`Gave up waiting: ${description ?? 'the condition'} (attempts: ${attempts})`
	),
};
