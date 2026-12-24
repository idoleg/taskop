import type { CommandStopReason, TaskSkipReason, VarLevel } from 'taskop-core/client';

import type {
	CliArgumentName,
	CliCodes,
	CliCommandName,
	CliLegendEntry,
	CliOptionName,
	CliQueryPhase,
	FactField,
	FactGroupName,
} from './cli-codes.types.ts';
import { labelOf } from './label-of.ts';
import type { MessageCatalog } from './messages.types.ts';

const HostsList = 'hosts and groups, comma-separated, `all` included';

const Commands: Record<CliCommandName, string> = {
	disconnect: 'close the ssh connections kept by runs (`defaults.keepConnections`); `taskop list` shows the open ones',
	exec: 'run a command on hosts, e.g. `taskop exec \'docker compose ps\' --hosts web1`',
	facts: 'facts of hosts: OS, architecture, versions of Docker and Compose, private IPs',
	list: 'list modules, tasks, hosts and groups',
	run: 'run tasks: `base` — a whole module, `base:sshd` — a task, `base:*`, `*:ufw`, `@setup` — a flow',
	vars: 'resolved vars of hosts: config < host < --var, functions called, secrets masked; without connecting',
};

const Arguments: Record<CliArgumentName, string> = {
	'exec-command': 'a shell command',
	'run-selectors': 'modules and tasks or one flow; `!` at the end (`docker:restart!`) confirms their dangerous tasks',
	'vars-selectors': 'also the declared vars of these tasks on their hosts, as in `taskop run`: `base:ufw`, `deploy`',
};

const Options: Record<CliOptionName, string> = {
	'bootstrap': 'connect with the parameters of bootstrapConnection',
	'check': 'only check, change nothing',
	'config': 'path to taskop.config.ts (searched in the current directory and above by default)',
	'diff': 'show the diff of the changed files',
	'disconnect-hosts': 'only these hosts and groups; without the flag — all',
	'exec-timeout': 'timeout of the command, e.g. 5m',
	'facts-hosts': `${HostsList}; without the flag — all`,
	'fail-fast': 'stop everything at the first error',
	'force-deferred': 'run the deferred actions even when a task failed on the host',
	'hosts': HostsList,
	'list-hosts': 'only the tasks allowed on these hosts or groups',
	'list-tree': 'tasks as a tree by modules',
	'loader': 'how to load the config: node — Node itself, tsx — when Node can\'t (.js imports)',
	'preflight-only': 'only connecting to the hosts and the preflight checks',
	'run-timeout': 'default timeout of each command, e.g. 5m',
	'run-var': 'override a var of the config, a task or a host (ctx.vars), can be repeated',
	'skip-preflight': 'run the tasks without the preflight checks',
	'skip-tags': 'without the tasks with these tags',
	'slowest': 'show the slowest commands in the summary',
	'start-at': 'skip everything before this task',
	'step': 'ask before each task: run, skip or abort the run',
	'tags': 'only the tasks with these tags',
	'vars-hosts': `${HostsList}; without selectors and the flag — all`,
	'vars-var': 'as in `taskop run`, one pair per flag',
	'verbose': 'show the check commands, their output and debug messages',
	'with-deps': 'add the unselected dependencies from dependsOn',
	'yes': 'answer «yes» to every confirmation: dangerous tasks and confirm inside tasks',
};

const Legend: Record<CliLegendEntry, string> = {
	'arguments': 'Arguments and flags:',
	'confirm': '! at the end — confirm the dangerous tasks without a question (quoted in zsh)',
	'dangerous': 'a dangerous task: asks for a confirmation before it runs',
	'dependencies': 'Only dependsOn changes the order: a dependency moves before the first task that needs it.',
	'flow': 'a flow: tasks in its own order; runs alone, without other selectors',
	'glob': '* — any part of the name',
	'module': 'a whole module',
	'order': 'Tasks run in the order of the selectors; a task selected twice (app app:health) runs twice.',
	'output': 'In the output:',
	'plural': 'a plural name — a comma-separated list, the flag can be repeated',
	'positional': 'positional — what to do (selectors, a command); --hosts — where, for every command',
	'repeat': 'a repeated run of a task',
	'root-task': 'a root task, without a module',
	'selectors': 'Selectors (taskop run):',
	'singular': 'a singular one — one value per flag, repeated: a value may hold a comma',
	'statuses': 'statuses',
	'tag': 'a tag of a task, for --tags and --skip-tags',
	'task': 'a task of a module',
};

const QueryPhases: Record<CliQueryPhase, string> = {
	disconnect: 'closing the connections',
	facts: 'querying the hosts',
	list: 'reading the config and the connections',
	vars: 'resolving the vars',
};

const VarLevels: Record<VarLevel, string> = { default: 'default', config: 'config', host: 'host', cli: '--var' };

const SkipReasons: Record<TaskSkipReason, string> = {
	'aborted': 'run aborted',
	'declined': 'not confirmed',
	'filtered': 'filtered out',
	'host-failed': 'host failed',
	'preflight-failed': 'a preflight check failed',
	'step-skip': 'skipped',
};

const StopReasons: Record<CommandStopReason, string> = { aborted: 'interrupted', timeout: 'timeout' };

const FactGroups: Record<FactGroupName, string> = { docker: 'docker', hardware: 'hardware', network: 'network', system: 'system' };

const FactFields: Record<FactField, string> = {
	'arch': 'architecture',
	'cpu': 'CPU',
	'directory': 'directory',
	'docker': 'docker',
	'drivers': 'drivers',
	'hostname': 'hostname',
	'interface': 'interface',
	'interfaces': 'interfaces',
	'kernel': 'kernel',
	'memory': 'memory',
	'model': 'model',
	'os': 'OS',
	'root-fs': 'root FS',
	'route': 'route',
	'timezone': 'timezone',
	'user': 'user',
	'version': 'version',
	'virtualization': 'virtualization',
};

const taskHosts = (hostNames: readonly string[] | undefined, chosen: boolean): string => {
	if (hostNames === undefined) {
		return 'hosts: given at run time';
	}

	return chosen ? `hosts: ${hostNames.join(', ')} (chosen at run time)` : `hosts: ${hostNames.join(', ')}`;
};

// `Timeout ×2, TCPSocketWrap`, in the order of first appearance
const countResources = (resources: readonly string[]): string => {
	const counts = new Map<string, number>();

	resources.forEach((resource) => counts.set(resource, (counts.get(resource) ?? 0) + 1));

	return [...counts]
		.map(([resource, count]) => (count > 1 ? `${resource} ×${count}` : resource))
		.join(', ');
};

/** The texts of the CLI itself: the help, the reporters, the views, prompts and its own errors. */
export const CliMessages: MessageCatalog<CliCodes> = {
	//// Help

	'cli.help.program': () => 'Tasks for setting up servers and deploying over SSH',
	'cli.help.after-error': () => '(more: --help)',
	'cli.help.command': ({ command }) => labelOf(Commands, command),
	'cli.help.argument': ({ argument }) => labelOf(Arguments, argument),
	'cli.help.option': ({ option }) => labelOf(Options, option),
	'cli.help.legend': ({ entry }) => labelOf(Legend, entry),

	//// Session

	'cli.config.not-found': ({ fileName, cwd }) => (
		`${fileName} not found in ${cwd} and above up to the root of the repository — give its path in \`--config\``
	),
	'cli.session.duration': ({ duration }) => `Time: ${duration}`,
	'cli.session.interrupt': () => 'Interrupted: stopping the commands and closing the connections. Ctrl+C again — exit at once.',
	'cli.session.config-loaded': ({ path, durationMs, loader }) => `Config ${path} loaded in ${durationMs} ms (${loader})`,
	'cli.session.log-failed': ({ detail }) => `The run log is not written: ${detail}`,
	'cli.session.log-path': ({ path }) => `Log: ${path}`,
	'cli.session.without-question': ({ commandLine }) => `Without the question: ${commandLine}`,
	'cli.session.hanging-resources': ({ resources }) => (
		`The run is over, but the process is still held by ${countResources(resources)}: a timer or a connection `
		+ 'a task did not close. Exiting with the code of the run.'
	),
	'cli.query.phase': ({ phase }) => labelOf(QueryPhases, phase),
	'cli.disconnect.closed': ({ hostNames }) => `Connections closed: ${hostNames.join(', ')}`,
	'cli.disconnect.none': () => 'No open connections',
	'cli.prompt.choose-hosts': ({ taskIds }) => `On which hosts to run ${taskIds.join(', ')}?`,
	'cli.prompt.secret-note': () => 'secret: shown only here, not written to the log',
	'cli.prompt.cancelled': ({ message }, render) => `Question cancelled: ${render(message)}`,
	'cli.option.empty-list': () => 'at least one name expected',
	'cli.option.invalid-var': ({ value }) => `key=value expected, got «${value}»`,

	//// Reporters

	'cli.reporter.other-run': ({ shownRunId, otherRunId }) => (
		`The console reporter shows one run (${shownRunId}), but an event of the run ${otherRunId} came: create a reporter per run`
	),
	'cli.var-level': ({ level }) => labelOf(VarLevels, level),
	'cli.task.skip-reason': ({ reason }) => labelOf(SkipReasons, reason),
	'cli.task.deferred': ({ actionName }) => `deferred: ${actionName}`,
	'cli.command.stopped': ({ reason }) => labelOf(StopReasons, reason),
	'cli.step.error-ignored': () => '(error ignored)',
	'cli.plan.rejected': () => 'The plan can\'t be run:',
	'cli.plan.title': ({ flow }) => (flow === undefined ? 'Plan' : `Plan of the flow @${flow}`),
	'cli.plan.confirmed': () => '(confirmed with `!`)',
	'cli.plan.var-function': () => 'computed at run time',
	'cli.plan.var-unset': () => 'not set',
	'cli.report.title': () => 'Summary:',
	'cli.report.tasks': () => 'tasks:',
	'cli.report.deferred': ({ actions }) => `deferred: ${actions}`,
	'cli.report.not-executed': ({ name }) => `${name} (not run)`,
	'cli.report.slowest': () => 'Slowest steps:',
	'cli.report.preflight-failed': () => 'Preflight checks failed — no task ran',
	'cli.report.aborted': () => 'Run aborted',
	'cli.report.total-time': ({ duration }) => `Total time: ${duration}`,
	'cli.host.connection': ({ kept }) => (kept ? 'connection already open' : 'new connection'),
	'cli.host.connected': ({ connection }) => `connected, ${connection}`,
	'cli.host.connected-via': ({ names, connection, jumps }) => `connected via ${names}, ${connection} (${jumps})`,
	'cli.host.jump-connection': ({ name, kept }) => `${name}: ${kept ? 'already open' : 'new'}`,
	'cli.host.connect-failed': () => 'failed to connect',
	'cli.host.connecting': ({ endpoint, jumpHost }) => (
		jumpHost === undefined ? `connecting to ${endpoint}` : `connecting to ${endpoint} via ${jumpHost}`
	),
	'cli.host.regular-connection': ({ endpoint }) => `switching to the regular connection ${endpoint}`,
	'cli.host.not-answering': ({ endpoint, moved }) => `${endpoint} does not answer, ${moved}`,
	'cli.host.rebooting': ({ reasons }, render) => (reasons.length === 0 ? 'reboot' : `reboot: ${reasons.map(render).join(', ')}`),
	'cli.host.rebooted': () => 'the host came back after the reboot',
	'cli.spinner.rebooting': () => 'waiting for the host after the reboot',
	'cli.spinner.connecting': () => 'connecting',

	//// Views

	'cli.vars.none': () => 'none',
	'cli.facts.not-queried': () => 'not queried: the run was aborted',
	'cli.facts.group': ({ group }) => labelOf(FactGroups, group),
	'cli.facts.field': ({ field }) => labelOf(FactFields, field),
	'cli.facts.unknown': () => 'unknown',
	'cli.facts.none': () => 'none',
	'cli.facts.memory': ({ total, swap }) => `${total}, swap ${swap ?? 'none'}`,
	'cli.facts.route': ({ interfaceName, gateway }) => {
		if (interfaceName === undefined) {
			return 'no default route';
		}

		return gateway === undefined ? `default on ${interfaceName}` : `default via ${gateway} (${interfaceName})`;
	},
	'cli.facts.docker-version': ({ version, composeVersion }) => `${version}, compose ${composeVersion ?? 'not installed'}`,
	'cli.facts.docker-drivers': ({ logDriver, storageDriver }) => `logs ${logDriver}, storage ${storageDriver}`,
	'cli.list.open-connections': () => 'Open connections:',
	'cli.list.close-hint': () => '(to close — taskop disconnect)',
	'cli.list.via': ({ name, jumpHost }) => `${name} (via ${jumpHost})`,
	'cli.list.hosts': () => 'Hosts:',
	'cli.list.groups': () => 'Groups:',
	'cli.list.task-hosts': ({ hostNames, chosen }) => taskHosts(hostNames, chosen),
	'cli.list.flow-hosts': ({ hosts }) => `hosts: ${hosts}`,
	'cli.list.flows': () => 'Flows:',
	'cli.list.tasks': () => 'Tasks:',
	'cli.list.root-tasks': () => '<root tasks>',
};
