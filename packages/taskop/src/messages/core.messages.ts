import type {
	CommandStopReason,
	ContextKindName,
	CoreErrorDetails,
	CoreTextParams,
	HostsOwnerKind,
	NameSubject,
	VarLevel,
	VarProblemParams,
} from 'taskop-core/client';
import type { CodedText } from 'taskop-shell/errors';

import { formatNames } from './format-list.ts';
import { labelOf } from './label-of.ts';
import type { MessageCatalog, RenderText } from './messages.types.ts';

const HostsOwners: Record<HostsOwnerKind, string> = {
	'flow': 'flow',
	'group': 'group',
	'jump-host': 'host',
	'module': 'module',
	'preflight': 'preflight check',
	'task': 'task',
};

const NameSubjects: Record<NameSubject, string> = {
	'flow': 'flow',
	'group': 'group',
	'host': 'host',
	'module': 'module',
	'root-task': 'root task',
	'task': 'task',
};

const VarLevels: Record<VarLevel, string> = {
	default: 'default',
	config: 'config',
	host: 'host',
	cli: '--var',
};

const hostsOwner = (ownerKind: HostsOwnerKind, owner: string): string => `${labelOf(HostsOwners, ownerKind)} \`${owner}\``;

// `base:ufw` on `web1`: var `rules` (host) /0/port — or `--var port` for `base:ufw`, the same on every host
const varPlace = ({ key, level, ownerKind, owner, hostName, path }: VarProblemParams): string => {
	const ownerName = ownerKind === 'preflight' ? `check \`${owner}\`` : `\`${owner}\``;

	if (level === 'cli') {
		return `\`--var ${key}\` for ${ownerName}${path === undefined ? '' : ` ${path}`}`;
	}

	const where = hostName === undefined ? ownerName : `${ownerName} on \`${hostName}\``;
	const source = level === undefined ? '' : ` (${labelOf(VarLevels, level)})`;

	return `${where}: var \`${key}\`${source}${path === undefined ? '' : ` ${path}`}`;
};

const varDetail = (params: VarProblemParams, render: RenderText): string => (
	params.detail === undefined ? '' : `: ${render(params.detail)}`
);

const listLines = (items: readonly CodedText[], render: RenderText): string => (
	items.map((item) => `- ${render(item)}`).join('\n')
);

const commandStop = (exitCode: number | null, stopReason: CommandStopReason | undefined): string => {
	if (stopReason === 'timeout') {
		return 'was stopped by the timeout';
	}

	if (stopReason === 'aborted') {
		return 'was interrupted';
	}

	return `exited with code ${exitCode ?? 'unknown'}`;
};

const ssh = (stderr: string, stopReason: CommandStopReason | undefined, exitCode: number | null): string => {
	if (stderr !== '') {
		return stderr;
	}

	return stopReason ?? `ssh exited with code ${exitCode ?? 'unknown'}`;
};

const ContextKinds: Record<ContextKindName, string> = {
	deferred: 'the deferred action',
	preflight: 'the preflight check',
	run: 'the run',
	task: 'the task',
};

// `the task base:sshd on web1`, `the run`
const contextPlace = (kind: ContextKindName, name: string | undefined, hostName: string | undefined): string => {
	const host = hostName === undefined ? undefined : `on ${hostName}`;

	return [labelOf(ContextKinds, kind), name, host].filter((part) => part !== undefined).join(' ');
};

/** The texts of the codes of `taskop-core`: errors, issues of the config and the plan, logs and questions. */
export const CoreMessages: MessageCatalog<CoreErrorDetails & CoreTextParams> = {
	//// Vars

	'core.vars.missing': (params) => (
		`${varPlace(params)} is not set: no default in the schema and no value of the config, the host or --var`
	),
	'core.vars.invalid': (params, render) => `${varPlace(params)}${varDetail(params, render)}`,
	'core.vars.cli-parse': (params, render) => `${varPlace(params)}${varDetail(params, render)}`,
	'core.vars.function-value': (params) => `${varPlace(params)}: the var function returned a function, not a value`,
	'core.vars.unknown-cli': ({ key, declaredKeys }) => (
		declaredKeys.length === 0
			? `\`--var ${key}\`: the tasks and checks of the plan declare no vars`
			: `\`--var ${key}\`: no task of the plan declares this var. Declared: ${declaredKeys.join(', ')}`
	),
	'core.vars.validation': ({ errors }, render) => `vars do not fit their schemas:\n${listLines(errors, render)}`,

	//// Config

	'core.config.invalid-name': ({ subject, name, moduleName }) => {
		const subjectLabel = labelOf(NameSubjects, subject);
		const what = moduleName === undefined ? subjectLabel : `${subjectLabel} in module \`${moduleName}\``;

		return `${what}: invalid name \`${name}\` — Latin letters, digits, \`.\`, \`_\` and \`-\` are allowed`;
	},
	'core.config.reserved-name': ({ name, kind }) => (
		name === 'local'
			? `the name \`local\` is reserved for the built-in host \`localHost\` (${kind})`
			: `the name \`${name}\` is reserved for the built-in group \`allHosts\` (${kind})`
	),
	'core.config.unregistered-host': ({ kind, name, ownerKind, owner }) => (
		ownerKind === 'jump-host'
			? `host \`${name}\` is the jumpHost of host \`${owner}\`, but is not registered in \`defineConfig\``
			: `${kind} \`${name}\` is used in ${hostsOwner(ownerKind, owner)}, but is not registered in \`defineConfig\``
	),
	'core.config.invalid-duration': ({ field, hostName, value }) => (
		hostName === undefined
			? `\`${field}\`: invalid duration ${value}`
			: `${field} of host \`${hostName}\`: invalid duration ${value}`
	),
	'core.config.empty-group': ({ group }) => `group \`${group}\` is empty: add hosts to it or remove it`,
	'core.config.all-hosts-in-groups': () => '`allHosts` is a built-in group, it does not go to `groups`',
	'core.config.local-host-in-hosts': () => (
		'`localHost` is a built-in host, it does not go to `hosts`: tasks that list it in their `hosts` get it'
	),
	'core.config.local-host-in-group': ({ group }) => (
		`\`localHost\` is not part of groups (group \`${group}\`): list it in the \`hosts\` of a task or a module`
	),
	'core.config.duplicate-host-name': ({ name }) => `the name \`${name}\` is used by several hosts or groups`,
	// parallel hosts: disabled until implemented
	// 'core.config.defaults-parallel': () => '`defaults.parallel` must be an integer ≥ 1',
	'core.config.defaults-slow-threshold': () => '`defaults.slowThresholdMs` must be ≥ 0',
	'core.config.defaults-log-directory': () => '`defaults.logDirectory` can\'t be empty',
	'core.config.defaults-keep-connections': () => (
		'`defaults.keepConnections` must be above zero: remove it to close the connections at the end of the run'
	),
	'core.config.empty-hosts': ({ ownerKind, owner }) => {
		if (ownerKind === 'flow') {
			return `hosts of flow \`${owner}\` is an empty list: name where it runs`;
		}

		if (ownerKind === 'preflight') {
			return `hosts of preflight check \`${owner}\` is an empty list: name hosts or remove hosts to run it everywhere`;
		}

		return `hosts of ${ownerKind} \`${owner}\` is an empty list: name hosts, \`chooseFrom(…)\` or remove hosts `
			+ 'to choose them with `--hosts`';
	},
	'core.config.duplicate-task': ({ taskId }) => `task \`${taskId}\` is declared several times`,
	'core.config.duplicate-module': ({ module }) => `module \`${module}\` is declared several times`,
	'core.config.task-in-modules': ({ taskIds }) => `the same task is in several modules: ${formatNames(taskIds)}`,
	'core.config.unknown-dependency': ({ dependency, taskId }) => (
		`task \`${dependency}\` is in the dependsOn of task \`${taskId}\`, but is in no module of \`defineConfig\``
	),
	'core.config.dependency-cycle': ({ taskIds }) => `a cycle in dependsOn: ${taskIds.map((id) => `\`${id}\``).join(' → ')}`,
	'core.config.flow-unknown-module': ({ module, flow }) => (
		`module \`${module}\` of flow \`${flow}\` is not registered in \`defineConfig\``
	),
	'core.config.flow-unknown-task': ({ task, flow }) => (
		`task \`${task}\` of flow \`${flow}\` is in no module of \`defineConfig\``
	),
	'core.config.flow-task-hosts': ({ flow, taskId, taskHostNames, hostNames }) => (
		`flow \`${flow}\`: task \`${taskId}\` runs on ${formatNames(taskHostNames)}, and the flow on ${formatNames(hostNames)}`
	),
	'core.config.flow-order': ({ flow, taskId, missing }) => (
		`flow \`${flow}\`: \`${taskId}\` depends on ${formatNames(missing)} — they must come earlier in the flow`
	),
	'core.config.empty-flow': ({ flow }) => `flow \`${flow}\` is empty`,
	'core.config.duplicate-flow': ({ flow }) => `flow \`${flow}\` is declared several times`,
	'core.config.preflight-without-run': ({ check }) => `preflight check \`${check}\` has neither \`run\` nor \`host\``,
	'core.config.preflight-repeated': ({ check, moduleName }) => (
		moduleName === undefined
			? `preflight check \`${check}\` is listed several times`
			: `preflight check \`${check}\` is listed several times in module \`${moduleName}\``
	),
	'core.config.preflight-name-clash': ({ check }) => `different preflight checks share the name \`${check}\``,
	'core.config.preflight-in-config-and-module': ({ check }) => (
		`preflight check \`${check}\` is listed in the config and in a module: in the config it already runs everywhere`
	),
	'core.config.validation': ({ issues }, render) => `Config errors:\n${listLines(issues, render)}`,
	'core.config.not-found': ({ path }) => `${path} not found`,
	'core.config.load-failed': ({ path, loader, detail, suggestTsx }, render) => {
		const failure = `Failed to load ${path} (${loader}): ${render(detail)}`;

		return suggestTsx
			? `${failure}\nIf the config imports \`.js\` instead of \`.ts\` or uses syntax Node does not strip (\`enum\`, \`namespace\`), `
			+ 'load it through tsx: `--loader tsx`'
			: failure;
	},
	'core.config.no-default-export': ({ path }) => `${path} must export \`defineConfig({ hosts, modules, … })\` by default`,
	'core.config.import-by-path': ({ parentPath, specifier, filePath }) => (
		`${parentPath} imports ${specifier} by path — a file of another package (${filePath}).\n`
		+ 'Import it by the name of the package: by path it is a second instance of the module, and the core does not '
		+ 'recognize its classes.'
	),

	//// Plan

	'core.plan.no-selectors': () => 'no task selected: name a module or a task, e.g. `base` or `base:sshd`',
	'core.plan.invalid-selector': ({ selector }) => (
		`selector \`${selector}\`: expected \`module\`, \`module:task\` or \`:task\`, optionally with \`*\` and \`!\` at the end`
	),
	'core.plan.unmatched-selector': ({ selector }) => `selector \`${selector}\` matched no task`,
	'core.plan.not-local': ({ taskIds }) => (
		`\`--hosts local\`: ${formatNames(taskIds)} do not run locally — their hosts have no \`localHost\``
	),
	'core.plan.unbound-tasks': ({ taskIds }) => `tasks ${formatNames(taskIds)} are bound to no hosts — use \`--hosts\``,
	'core.plan.choose-hosts': ({ taskIds, hostNames }) => (
		`hosts of ${formatNames(taskIds)} are chosen explicitly — use \`--hosts\` (${formatNames(hostNames)})`
	),
	'core.plan.unknown-start-at': ({ runId }) => `\`--start-at\`: task \`${runId}\` is not in the plan`,
	'core.plan.empty': () => 'empty plan: no «host × task» pair is left after the filters',
	'core.plan.flow-not-alone': ({ selectors }) => `a flow runs alone, without other selectors: ${formatNames(selectors)}`,
	'core.plan.unknown-flow': ({ flow, flows }) => (
		flows.length === 0 ? `flow \`${flow}\` not found` : `flow \`${flow}\` not found. Known: ${formatNames(flows)}`
	),
	'core.plan.flow-outside-hosts': ({ flow, hostNames, selected }) => (
		`flow \`${flow}\` runs on ${formatNames(hostNames)}, selected ${formatNames(selected)}`
	),
	'core.plan.local-host-unused': () => '`--hosts`: `local` is only for tasks with `localHost` in hosts, and the config has none',
	'core.plan.unknown-host': ({ name }) => `\`--hosts\`: host or group \`${name}\` is not registered in \`defineConfig\``,
	'core.plan.rejected': ({ errors }, render) => `The plan has errors:\n${listLines(errors, render)}`,
	'core.plan.host-filter': ({ errors }, render) => errors.map((error) => render(error)).join('\n'),
	'core.plan.nothing-to-confirm': ({ selector, flow }) => (
		flow
			? `\`${selector}\`: the flow has no dangerous tasks — \`!\` confirms nothing`
			: `\`${selector}\`: no dangerous task among the selected ones — \`!\` confirms nothing`
	),
	'core.plan.missing-dependencies': ({ taskId, missing }) => (
		`\`${taskId}\` depends on ${formatNames(missing)}, but they are not selected — add them or run with \`--with-deps\``
	),
	'core.plan.excluded-task': ({ taskId, hostNames, selected }) => (
		`\`${taskId}\` does not run: allowed on ${formatNames(hostNames)}, selected ${formatNames(selected)}`
	),
	'core.plan.dependency-moved': ({ dependencyId, taskId }) => (
		`\`${dependencyId}\` runs earlier, before \`${taskId}\`: it is in its dependsOn`
	),

	//// Contexts and the run

	'core.context.expired': ({ kind, hostName, taskId, actionName }) => (
		`The context of ${contextPlace(kind, taskId ?? actionName, hostName)} has finished: keep no ctx after the end of its function`
	),
	'core.context.abandoned-work': ({ kind, hostName, taskId, actionName, error }, render) => (
		`Work started by ${contextPlace(kind, taskId ?? actionName, hostName)} without await was stopped when it ended: `
		+ `${render(error)}. The run goes on; await what a task starts`
	),
	'core.context.not-host': ({ functionName }) => `${functionName}(ctx) needs the context of a host, but got the context of the run`,
	'core.context.unbound': () => (
		'The context was not created by the runner: ctx can\'t be assembled by hand, in tests use `createTestContext`'
	),
	'core.context.no-host-services': ({ kind }) => `A ${kind} context has no services of a host`,
	'core.core-copy.duplicate': ({ firstPath, firstVersion, secondPath, secondVersion }) => (
		`Two copies of taskop-core in one thread: ${firstPath} (${firstVersion}), ${secondPath} (${secondVersion}). `
		+ 'Import the core by the name of the package, not by path, and keep one version of it in the dependencies'
	),
	'core.duration.invalid': ({ value }) => (
		`Invalid duration «${value}»: expected a number with a unit ms, s, m or h, e.g. '5m'`
	),
	'core.run.finished': ({ runId }) => `Run ${runId} has already finished: its events no longer come, the result is in run.getResult()`,
	'core.facade.memory-in-worker': () => (
		'A config in memory works only with `isolation: \'none\'`: the worker loads the config from a file'
	),
	'core.facade.worker-unsupported': () => 'The `worker` isolation is not supported yet: use `none`',
	'core.facade.reload-unsupported': () => 'Reloading the config works only with `isolation: \'worker\'`',

	//// Commands

	'core.command.failed': ({ commandName, command, exitCode, stopReason, host, stderrTail, stderrCut }) => {
		const what = commandName === undefined ? 'Command' : `Command \`${commandName}\``;
		const where = host === undefined ? 'locally' : `on ${host}`;
		const stderr = stderrCut ? `… (the whole stderr is in the run log)\n${stderrTail}` : stderrTail;

		return [`${what} ${where} ${commandStop(exitCode, stopReason)}: ${command}`, stderr].filter(Boolean).join('\n');
	},
	'core.command.read-only': ({ phase, command }) => (
		phase === 'run'
			? `While connecting to hosts and in the preflight of the run only { readOnly: true } commands are allowed: ${command}`
			: `Preflight checks allow only { readOnly: true } commands: ${command}`
	),
	'core.command.secret-argument': ({ position, kind }) => (
		kind === 'remote'
			? `Interpolation ${position} is a remote secret: its value exists only on the host.\n`
			+ 'Pass the key in the `env` option: `remote(ctx, { env: { NAME: key } })`.'
			: `Interpolation ${position} is a secret: arguments of commands are seen in \`ps\` and ssh logs.\n`
				+ 'Pass the value through the `input` option (stdin), `env` or as a file through `file(ctx).content`;\n'
				+ 'if an argument is unavoidable, wrap it explicitly in `unsafeSecretArg(value)`.'
	),
	'core.env.invalid-names': ({ names }) => `env: invalid names of environment variables: ${formatNames(names)}`,
	'core.env.remote-secret-local': ({ label }) => (
		`env: the remote secret ${label} is evaluated only on the host — it can't be passed to local(ctx)`
	),
	'core.env.secret-with-input': () => (
		'env with a local secret passes the script through stdin — it can\'t be used together with `input`'
	),
	'core.programs.missing': ({ programs, hostName, by }) => `${by}: ${programs.join(', ')} not found on host ${hostName} — install`,
	'core.sync.failed': ({ localDirectory, destination, stderr, exitCode }) => (
		`rsync ${localDirectory} → ${destination} failed: ${stderr === '' ? `exit code ${exitCode ?? 'unknown'}` : stderr}`
	),
	'core.ssh.no-socket-directory': ({ maxLength, candidates }) => (
		`No directory for ssh control sockets shorter than ${maxLength} bytes: ${candidates.join(', ')}`
	),
	'core.ssh.unsafe-endpoint': ({ host, user }) => {
		const hostField = host === undefined ? undefined : `host ${JSON.stringify(host)}`;
		const userField = user === undefined ? undefined : `user ${JSON.stringify(user)}`;
		const fields = [hostField, userField].filter((field) => field !== undefined);

		return `ssh: ${fields.join(', ')} — can't be empty, start with \`-\` or contain spaces or control characters`;
	},
	'core.rsync.unsafe-path': ({ path }) => (
		`rsync: the remote path ${JSON.stringify(path)} can't be passed safely — rsync gives it to the shell of the host unquoted; `
		+ 'Latin letters, digits and _/.,:=@%+- are allowed, without a leading `-`'
	),

	//// Connections and reboots

	'core.connection.failed': ({ hostName, stderr, stopReason, exitCode, sudoPassword }) => {
		const details = ssh(stderr, stopReason, exitCode);
		const sudo = sudoPassword ? ' (sudo -n failed: the user needs NOPASSWD in sudoers)' : '';

		return `Failed to connect to ${hostName}: ${details}${sudo}`;
	},
	'core.connection.regular-timeout': ({ hostName, endpoint, timeout, stderr, stopReason, exitCode }) => (
		`The regular connection to ${hostName} (${endpoint}) did not answer in ${timeout}: ${ssh(stderr, stopReason, exitCode)}`
	),
	'core.connection.regular-rejected': ({ hostName, endpoint, stderr }) => (
		`The regular connection to ${hostName} (${endpoint}) rejected the key: ${stderr}`
	),
	'core.connection.regular-host-key': ({ hostName, endpoint, knownHostsName, fingerprint, offending }) => [
		`The regular connection to ${hostName} (${endpoint}) was refused by ssh: the host key does not match known_hosts`,
		offending === undefined ? '' : ` (the old one is ${offending})`,
		fingerprint === undefined ? '' : `, the server sent ${fingerprint}`,
		'. If the server was reinstalled, remove the old key',
		knownHostsName === undefined ? '' : ` (\`ssh-keygen -R '${knownHostsName}'\`)`,
		' and run again; otherwise check the fingerprint against the console of the provider first',
	].join(''),
	'core.reboot.timeout': ({ hostName, timeout }) => `${hostName} did not come back after the reboot in ${timeout}`,
	'core.reboot.boot-timeout': ({ hostName, timeout }) => (
		`${hostName} rebooted, but systemd did not boot: not booted in ${timeout}`
	),
	'core.reboot.boot-state': ({ hostName, state }) => (
		`${hostName} rebooted, but systemd did not boot: the state «${state === '' ? 'unknown' : state}»`
	),
	'core.reboot.multiline-reason': ({ reason }) => `A reboot reason must be a single line: ${JSON.stringify(reason)}`,
	'core.reboot.kernel': () => 'newer kernel',

	//// Interaction

	'core.interaction.required': ({ kind, message, reason, hostName, taskId, hint }, render) => {
		const where = [hostName, taskId].filter(Boolean).join(' ');
		const need = kind === 'values' ? 'A secret has to be shown to the user' : 'An answer of the user is needed';
		const lines = [`${need}, but the run is not interactive: ${render(message)}`];

		if (reason !== undefined && reason !== '') {
			lines.push(`Reason: ${reason}${where === '' ? '' : ` (${where})`}`);
		} else if (where !== '') {
			lines.push(`Where: ${where}`);
		}

		return [...lines, render(hint)].join('\n');
	},
	'core.ask.reboot': ({ hostName, reasons }, render) => (
		reasons.length === 0 ? `Reboot ${hostName}?` : `Reboot ${hostName}? Reasons: ${reasons.map(render).join(', ')}`
	),
	'core.ask.dangerous-task': ({ runId, hostName }) => `Run the dangerous task ${runId} on ${hostName}?`,
	'core.ask.dangerous-task-hint': ({ taskId }) => (
		`Confirm dangerous tasks with \`--yes\` or \`!\` at the end of the selector: \`${taskId}!\`.`
	),
	'core.ask.step': ({ runId, hostName }) => `Task ${runId} on ${hostName}`,
	'core.ask.step-run': () => 'run',
	'core.ask.step-skip': () => 'skip',
	'core.ask.step-abort': () => 'abort the run',
	'core.ask.step-abort-hint': () => 'the other tasks and deferred actions do not run',
	'core.ask.step-hint': () => 'A step-by-step run needs a terminal: run without `--step`.',
	'core.ask.confirm-hint': () => 'Confirm with `--yes`.',
	'core.ask.select-hint': () => 'A choice is possible only in an interactive terminal.',
	'core.ask.input-hint': () => 'Input is possible only in an interactive terminal.',
	'core.ask.values-hint': () => 'A secret is shown only in an interactive terminal.',

	//// Logs

	'core.log.close-failed': ({ detail }) => `Failed to close a connection: ${detail}`,
	'core.log.preflight-skipped': ({ checks }) => `Preflight checks skipped: ${checks.join(', ')}`,
	'core.log.listener-failed': ({ eventType, error }, render) => `An event listener failed on \`${eventType}\`: ${render(error)}`,
	'core.log.error-ignored': ({ error }, render) => `Error ignored (ignoreErrors): ${render(error)}`,
	'core.log.short-secret': ({ minLength }) => `A secret shorter than ${minLength} characters is not masked in the output`,
	'core.log.failed-units': ({ units }) => (
		`systemd units failed after the reboot:\n${units.length === 0 ? '(empty list)' : units.join('\n')}`
	),
	'core.log.reboot-declined': () => 'Reboot declined: the mark stays, the reboot is offered on the next run',
	'core.log.undeclared-var': ({ key }) => `ctx.vars.${key}: the task reads a var it does not declare — declare it in its vars`,
};
