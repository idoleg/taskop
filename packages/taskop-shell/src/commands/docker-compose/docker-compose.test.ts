import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';

import { describe, expect, it } from 'vitest';

import { toScript } from '../../shell/index.ts';
import { fixture } from '../../testing.ts';

import type { RawShell } from '../../shell/index.ts';
import { dockerLoginCheck, dockerPublishedPorts, dockerRun } from '../docker/index.ts';

import {
	dockerComposeConfig,
	dockerComposeConfigHashes,
	dockerComposeContainers,
	dockerComposeDryRun,
	dockerComposeExec,
	dockerComposeRestart,
	dockerComposeUp,
	dockerImageIds,
	dockerRegistryImages,
} from './docker-compose.ts';

const output = (stdout: string, exitCode = 0, stderr = ''): { stdout: string; stderr: string; exitCode: number } => (
	{ stdout, stderr, exitCode }
);

const Project = { projectDirectory: '/root/app', files: ['compose.yml'], envFiles: ['.env', 'tags.env'] };

describe('dockerComposeUp', () => {
	it('files and env files in order, --remove-orphans, a quiet pull and services', () => {
		expect(dockerComposeUp.build({ ...Project, pull: 'always', services: ['app-api'] }).text).toBe([
			'cd /root/app && docker compose -f compose.yml --env-file .env --env-file tags.env',
			'up -d --remove-orphans --quiet-pull --pull always -- app-api',
		].join(' '));
		expect(dockerComposeUp.build({ projectDirectory: '/root/app' }).text)
			.toBe('cd /root/app && docker compose  up -d --remove-orphans --quiet-pull ');
	});

	it.each<[number | undefined, string]>([
		[undefined, ''],
		[0, ' --wait'],
		[300, ' --wait --wait-timeout 300'],
	])('wait %j', (waitSeconds, expected) => {
		expect(dockerComposeUp.build({ projectDirectory: '/app', pull: 'missing', waitSeconds }).text)
			.toBe(`cd /app && docker compose  up -d --remove-orphans --quiet-pull --pull missing${expected}`);
	});

	it.each([
		['created', true],
		['recreated', true],
		['unchanged', false],
	])('says whether it changed a container: %s', (name, changed) => {
		// the events go to stderr
		expect(dockerComposeUp.parse(output('', 0, fixture(`docker-compose/up/${name}`)), Project)).toBe(changed);
	});
});

describe('dockerComposeDryRun', () => {
	it('--dry-run before up', () => {
		expect(dockerComposeDryRun.build({ projectDirectory: '/app', pull: 'missing' }).text)
			.toBe('cd /app && docker compose  --dry-run up -d --remove-orphans --pull missing');
	});

	it('plans a recreate of every changed container, without the temporary names of compose', () => {
		expect(dockerComposeDryRun.parse(output('', 0, fixture('docker-compose/dry-run.recreate')), Project)).toEqual({
			changes: [
				{ kind: 'container', name: 'demo-api-1', action: 'recreate' },
				{ kind: 'container', name: 'demo-worker-1', action: 'recreate' },
			],
		});
	});

	it('the strongest event per resource, `Running` is no change', () => {
		const stdout = [
			' Container app-db-1  Running',
			' Container app-api-1  Recreate',
			' Container app-api-1  Recreated',
			' Container app-api-1  Started',
			'✔ DRY-RUN MODE -  Container app-worker-1  Started  0.1s',
			' Network app_default  Creating',
		].join('\n');

		expect(dockerComposeDryRun.parse(output(stdout), Project)).toEqual({
			changes: [
				{ kind: 'container', name: 'app-api-1', action: 'recreate' },
				{ kind: 'container', name: 'app-worker-1', action: 'start' },
				{ kind: 'network', name: 'app_default', action: 'create' },
			],
		});
	});

	it('nothing changes in an up to date project; one-shot containers start again', () => {
		expect(dockerComposeDryRun.parse(output(fixture('docker-compose/dry-run.up-to-date')), Project)).toEqual({ changes: [] });

		const plan = dockerComposeDryRun.parse(output(fixture('docker-compose/dry-run.one-shot-migrations')), Project);
		const changes = 'changes' in plan ? plan.changes : [];

		expect(changes).toHaveLength(4);
		expect(changes.every(({ name, action }) => name.includes('migration') && action === 'start')).toBe(true);
	});

	it('a failure is the error of the plan: its last line', () => {
		expect(dockerComposeDryRun.parse(output('', 1, fixture('docker-compose/dry-run.no-config')), Project))
			.toEqual({ error: 'no configuration file provided: not found' });
	});
});

describe('the state of a project', () => {
	it('the config hash of every service', () => {
		expect([...dockerComposeConfigHashes.parse(output(fixture('docker-compose/config-hashes.two-services')), Project).keys()])
			.toEqual(['api', 'worker']);
	});

	it('the containers: the config hash and the image of each; a changed env changes the hash of its service', () => {
		const containers = dockerComposeContainers.parse(output(fixture('docker-compose/containers.two-services')), Project);
		const hashes = dockerComposeConfigHashes.parse(output(fixture('docker-compose/config-hashes.two-services')), Project);
		const changed = dockerComposeConfigHashes.parse(output(fixture('docker-compose/config-hashes.changed-env')), Project);
		const [api] = containers;

		expect(api).toMatchObject({ name: 'demo-api-1', service: 'api', reference: 'redis:7-alpine' });
		expect(api.imageId).toMatch(/^sha256:/);
		expect(containers.every(({ service, configHash }) => hashes.get(service) === configHash)).toBe(true);
		expect(changed.get('api')).not.toBe(api.configHash);
		expect(changed.get('worker')).toBe(hashes.get('worker'));
	});

	it('a project of a host, all up to date', () => {
		const containers = dockerComposeContainers.parse(output(fixture('docker-compose/containers.many-services')), Project);
		const hashes = dockerComposeConfigHashes.parse(output(fixture('docker-compose/config-hashes.many-services')), Project);
		const imageIds = dockerImageIds.parse(output(fixture('docker/image-ids.many-services')), []);

		expect(hashes.size).toBe(16);
		expect(containers).toHaveLength(16);
		expect(containers.every(({ service, configHash }) => hashes.get(service) === configHash)).toBe(true);
		expect(containers.every(({ reference, imageId }) => imageIds.get(reference) === imageId)).toBe(true);
	});

	it('a pulled image: only the containers of its reference are on the old one', () => {
		const containers = dockerComposeContainers.parse(output(fixture('docker-compose/containers.many-services')), Project);
		const imageIds = dockerImageIds.parse(output(fixture('docker/image-ids.new-image')), []);

		expect(containers
			.filter(({ reference, imageId }) => imageIds.get(reference) !== imageId)
			.map(({ service }) => service))
			.toEqual(['shop-api', 'shop-api-migration']);
	});

	it('no containers', () => {
		expect(dockerComposeContainers.parse(output(fixture('docker-compose/containers.none')), Project)).toEqual([]);
	});

	it('what the references point to now; a missing image is `null`', () => {
		expect(dockerImageIds.parse(output(fixture('docker/image-ids.present-and-missing')), [])).toEqual(new Map([
			['redis:7-alpine', 'sha256:858f009f9709ce576febc734aa78b8f6d624b82571f9ddb6bda4377c833b3499'],
			['alpine:3.22', 'sha256:2e0b81d60597f449baa56dc25d355367869d2dca4cd57e866f1e2b52af3eb55f'],
			['example/missing:latest', null],
		]));
	});

	it('images behind the registry', () => {
		const images = dockerRegistryImages.parse(output(fixture('docker/registry-images.current-and-outdated')), Project);
		const outdated = images.filter(({ registryDigest, pulledDigests }) => !pulledDigests.includes(registryDigest));

		expect(images).toHaveLength(12);
		expect(outdated.map(({ image }) => image)).toEqual(['example/vpn:latest', 'example/proxy:v3.7']);
	});
});

describe('the scripts of the state through bash', () => {
	// stands in for docker: two containers, what their tags point to now; the images of the project, their digests
	// in the registry (none for postgres) and the ones they were pulled with
	const FakeDocker = String.raw`docker() {
	case "$1 $2" in
		"compose -f")
			if [[ "$*" == *"config --images"* ]]; then echo api:2; echo postgres:16; echo api:2;
			else echo id1; echo id2; fi ;;
		"inspect --format")
			echo '{"Name":"/app-api-1","Image":"sha256:1","Reference":"api:2","Service":"api","ConfigHash":"old-hash"}' ;;
		"image inspect")
			if [[ "$4" == *RepoDigests* ]]; then printf '%s@sha256:pulled ' "$6";
			elif [ "$6" = api:2 ]; then echo sha256:2; else return 1; fi ;;
		"buildx imagetools")
			if [ "$7" = api:2 ]; then printf sha256:registry; else echo 'ERROR: failed to authorize' >&2; return 1; fi ;;
	esac
}`;

	// the scripts only `cd` into the project directory: any existing one will do
	const runScript = (command: RawShell): string =>
		execFileSync('bash', ['-c', `set -euo pipefail; ${FakeDocker}\n${toScript(command)}`], { encoding: 'utf8' });

	const Temporary = { projectDirectory: tmpdir(), files: ['compose.yml'] };

	it('every image once, its digest in the registry and the ones it was pulled with', () => {
		expect(dockerRegistryImages.parse(output(runScript(dockerRegistryImages.build(Temporary))), Temporary)).toEqual([
			{ image: 'api:2', registryDigest: 'sha256:registry', pulledDigests: ['sha256:pulled'] },
			{ image: 'postgres:16', registryDigest: '', pulledDigests: ['sha256:pulled'] },
		]);
	});

	it('the containers by the ids of compose, the ids of the references; a missing image is no failure', () => {
		expect(dockerComposeContainers.parse(output(runScript(dockerComposeContainers.build(Temporary))), Temporary))
			.toEqual([{ name: 'app-api-1', service: 'api', configHash: 'old-hash', imageId: 'sha256:1', reference: 'api:2' }]);
		expect(dockerImageIds.parse(output(runScript(dockerImageIds.build(['api:2', 'postgres:16']))), []))
			.toEqual(new Map([['api:2', 'sha256:2'], ['postgres:16', null]]));
	});
});

describe('other compose commands', () => {
	it('restart and config', () => {
		expect(dockerComposeRestart.build({ ...Project, services: ['vector', 'traefik'] }).text)
			.toBe('cd /root/app && docker compose -f compose.yml --env-file .env --env-file tags.env restart -- vector traefik');
		expect(dockerComposeConfig.build({ projectDirectory: '/root/app/stacks.taskop-staging' }).text)
			.toBe('cd /root/app/stacks.taskop-staging && docker compose  config -q');
	});

	it('exec: -T, user and env before the service, secrets read by sh, the command keeps its argv', () => {
		expect(dockerComposeExec.build({
			projectDirectory: '/home/me/app',
			service: 'postgres',
			command: ['psql', '-h', '127.0.0.1', '-c', 'select 1'],
			user: 'postgres',
			env: { PGDATABASE: 'app' },
			secretEnvNames: ['PGPASSWORD'],
		}).text).toBe([
			'cd /home/me/app && docker compose  exec -T --user postgres -e PGDATABASE=app -- postgres',
			`sh -c 'read -r PGPASSWORD; export PGPASSWORD; exec "$@"' sh psql -h 127.0.0.1 -c 'select 1'`,
		].join(' '));
		expect(dockerComposeExec.build({ ...Project, service: 'redis', command: ['redis-cli', 'ping'] }).text)
			.toBe('cd /root/app && docker compose -f compose.yml --env-file .env --env-file tags.env exec -T -- redis redis-cli ping');
	});
});

describe('docker commands', () => {
	it('run: --rm, -i only for stdin, volumes and env before the image, then the command', () => {
		expect(dockerRun.build({
			image: 'restic/restic:0.17.3',
			command: ['snapshots'],
			volumes: [{ source: '/data', target: '/data', readOnly: true }, { source: '/cache', target: '/root/.cache' }],
			env: { RESTIC_REPOSITORY: '/data/repo' },
		}).text).toBe([
			'docker run --rm -v /data:/data:ro -v /cache:/root/.cache -e RESTIC_REPOSITORY=/data/repo',
			'-- restic/restic:0.17.3 snapshots',
		].join(' '));
		expect(dockerRun.build({ image: 'alpine', interactive: true }).text).toBe('docker run --rm -i -- alpine');
	});

	it('run: secrets are read from stdin by sh, the command keeps its argv', () => {
		expect(dockerRun.build({ image: 'postgres:16-alpine', command: ['psql', '-c', 'select 1'], secretEnvNames: ['PGPASSWORD'] }).text)
			.toBe([
				'docker run --rm -i -- postgres:16-alpine',
				`sh -c 'read -r PGPASSWORD; export PGPASSWORD; exec "$@"' sh psql -c 'select 1'`,
			].join(' '));
	});

	it('rejects a secret name that is not a variable name: the names are code of the script', () => {
		const error: unknown = expect.objectContaining({
			code: 'shell.docker.invalid-env-names',
			details: { names: ['A; id', '1A'] },
		});
		const secretEnvNames = ['TOKEN', 'A; id', '1A'];

		expect(() => dockerRun.build({ image: 'alpine', command: ['true'], secretEnvNames })).toThrow(error);
		expect(() => dockerComposeExec.build({ projectDirectory: '/srv/app', service: 'db', command: ['true'], secretEnvNames }))
			.toThrow(error);
	});

	it('published ports: host addresses and ports, ranges expanded, exposed-only ports skipped', () => {
		expect(dockerPublishedPorts.build().text).toBe(`docker ps --format '{{.Names}}\t{{.Ports}}'`);
		expect(dockerPublishedPorts.parse(output([
			'traefik\t0.0.0.0:443->443/tcp, [::]:443->443/tcp',
			'postgres\t127.0.0.1:5432->5432/tcp',
			'wireguard\t0.0.0.0:9000-9001->9000-9001/udp, 8080/tcp',
			'worker\t',
			'',
		].join('\n')))).toEqual([
			{ container: 'traefik', address: '0.0.0.0', port: 443, proto: 'tcp' },
			{ container: 'traefik', address: '::', port: 443, proto: 'tcp' },
			{ container: 'postgres', address: '127.0.0.1', port: 5432, proto: 'tcp' },
			{ container: 'wireguard', address: '0.0.0.0', port: 9000, proto: 'udp' },
			{ container: 'wireguard', address: '0.0.0.0', port: 9001, proto: 'udp' },
		]);
	});

	it('published ports of real hosts', () => {
		expect(dockerPublishedPorts.parse(output(fixture('docker/published-ports.running')))).toEqual([
			{ container: 'demo-api-1', address: '127.0.0.1', port: 8080, proto: 'tcp' },
		]);
		expect(dockerPublishedPorts.parse(output(fixture('docker/published-ports.mixed'))).map(({ port }) => port))
			.toEqual([8181, 80, 443, 8182, 51000]);
	});

	it('login check: code 1 is «not logged in»', () => {
		expect(dockerLoginCheck.parse(output(fixture('docker/login-check.not-logged-in'), 1), 'registry.example.com')).toBe(false);
	});
});
