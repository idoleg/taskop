import type { CommandOptions, Duration, ExecResult, StepResult } from 'taskop-core';
import type { ComposeProject, ComposePull } from 'taskop-shell';

import type { ComposePlannedChange } from './compose-plan/compose-plan.types.ts';
import type { ComposeUpResult } from './compose/compose.types.ts';
import type { ComposeExecOptions } from './exec/exec.types.ts';
import type { DockerContainerState } from './inspect/inspect.types.ts';
import type { DockerLoginOptions } from './login/login.types.ts';
import type { DockerContainer } from './ps/ps.types.ts';
import type { DockerPublishedPort } from './published-ports/published-ports.types.ts';
import type { ComposeRestartOptions } from './restart/restart.types.ts';
import type { DockerRunOptions } from './run/run.types.ts';

export type { ComposeProject, ComposePull } from 'taskop-shell';

export interface ComposeUpOptions extends ComposeProject {
	readonly services?: readonly string[];
	readonly pull?: ComposePull;
	// `--wait`: fails unless every service is running (healthy, if it has a healthcheck); a duration is `--wait-timeout`
	readonly wait?: boolean | Duration;
}

export type DockerReadOptions = Pick<CommandOptions, 'quiet'>;

export interface DockerApi {
	/** Running containers; read-only. */
	ps: (options?: DockerReadOptions) => Promise<readonly DockerContainer[]>;
	/**
	 * Host ports of running containers; read-only. With `userland-proxy: false` they go through iptables only
	 * and `ss -ltn` doesn't show them.
	 */
	publishedPorts: (options?: DockerReadOptions) => Promise<readonly DockerPublishedPort[]>;
	/** Read-only; containers that don't exist are left out instead of failing. */
	inspect: (names: readonly string[], options?: DockerReadOptions) => Promise<readonly DockerContainerState[]>;
	/**
	 * `docker compose up` after a dry run: nothing planned is `ok` without `up`, otherwise the plan is logged with reasons.
	 * `pull: 'always'` also recreates services whose image in the registry is newer than the pulled one.
	 * `changed` only if compose created, recreated or started a container.
	 * In check mode the plan is made from the compose files already on the host: files that an earlier step of the same
	 * run would write are not there yet. Upload them first (a separate run of that task) to see the real plan.
	 * @example
	 * await docker(ctx).compose({ projectDirectory: '/srv/app', pull: 'always', wait: '2m' });
	 */
	compose: (options: ComposeUpOptions) => Promise<ComposeUpResult>;
	/** Read-only: what `compose` would do, with the reasons of every recreate; made from the files on the host. */
	composePlan: (options: ComposeUpOptions) => Promise<ComposePlannedChange[]>;
	/** `docker compose restart` of the services; always `changed`. */
	restart: (options: ComposeRestartOptions) => Promise<StepResult>;
	/** `docker compose config -q`: read-only, e.g. `validate` of `file.tree`. */
	composeConfig: (options: ComposeProject) => Promise<ExecResult>;
	/**
	 * `docker run --rm`: a one-off container with a command, on the host or, with `local`, in docker of the machine
	 * running `taskop`. `secretEnv` goes through stdin, never into argv.
	 * @example
	 * await docker(ctx).run({
	 * 	image: 'alpine:3',
	 * 	command: ['tar', '-czf', '/backup/data.tar.gz', '-C', '/data', '.'],
	 * 	volumes: [{ source: '/srv/app/data', target: '/data', readOnly: true }, { source: '/srv/backups', target: '/backup' }],
	 * });
	 */
	run: (options: DockerRunOptions) => Promise<ExecResult>;
	/**
	 * A command in the running container of a compose service; `changed` unless `readOnly`.
	 * @example
	 * await docker(ctx).exec({ projectDirectory: '/srv/app', service: 'api', command: ['npm', 'run', 'migrate'] });
	 */
	exec: (options: ComposeExecOptions) => Promise<ExecResult>;
	/** `docker login --password-stdin`; `ok` when the stored credentials of the registry are already these. */
	login: (options: DockerLoginOptions) => Promise<StepResult>;
}
