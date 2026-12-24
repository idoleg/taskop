import type { CommandStopReason, ConfigLoaderName, TaskSkipReason, VarLevel } from 'taskop-core/client';
import type { CodedTextFrom, TaskopText } from 'taskop-shell/errors';

// Type aliases, not interfaces, all through: params must fit `TextParams`, and an interface has no index signature.

type Empty = Record<string, never>;

export type CliCommandName = 'disconnect' | 'exec' | 'facts' | 'list' | 'run' | 'vars';

export type CliArgumentName = 'exec-command' | 'run-selectors' | 'vars-selectors';

// an option of one command is prefixed with it: `run-timeout`, `exec-timeout`
export type CliOptionName
	= | 'bootstrap'
		| 'check'
		| 'config'
		| 'diff'
		| 'disconnect-hosts'
		| 'exec-timeout'
		| 'facts-hosts'
		| 'fail-fast'
		| 'force-deferred'
		| 'hosts'
		| 'list-hosts'
		| 'list-tree'
		| 'loader'
		| 'preflight-only'
		| 'run-timeout'
		| 'run-var'
		| 'skip-preflight'
		| 'skip-tags'
		| 'slowest'
		| 'start-at'
		| 'step'
		| 'tags'
		| 'vars-hosts'
		| 'vars-var'
		| 'verbose'
		| 'with-deps'
		| 'yes';

// the titles and the descriptions of the legend after the help
export type CliLegendEntry
	= | 'arguments'
		| 'confirm'
		| 'dangerous'
		| 'dependencies'
		| 'flow'
		| 'glob'
		| 'module'
		| 'order'
		| 'output'
		| 'plural'
		| 'positional'
		| 'repeat'
		| 'root-task'
		| 'selectors'
		| 'singular'
		| 'statuses'
		| 'tag'
		| 'task';

// what a query is busy with, under its spinner
export type CliQueryPhase = 'disconnect' | 'facts' | 'list' | 'vars';

export type FactGroupName = 'docker' | 'hardware' | 'network' | 'system';

export type FactField
	= | 'arch'
		| 'cpu'
		| 'directory'
		| 'docker'
		| 'drivers'
		| 'hostname'
		| 'interface'
		| 'interfaces'
		| 'kernel'
		| 'memory'
		| 'model'
		| 'os'
		| 'root-fs'
		| 'route'
		| 'timezone'
		| 'user'
		| 'version'
		| 'virtualization';

/** The errors the CLI throws itself. */
export type CliErrorDetails = {
	readonly 'cli.config.not-found': { readonly fileName: string; readonly cwd: string };
	readonly 'cli.prompt.cancelled': { readonly message: TaskopText };
	readonly 'cli.reporter.other-run': { readonly shownRunId: string; readonly otherRunId: string };
};

export type CliErrorCode = keyof CliErrorDetails;

/** Every other text of the CLI: the help, the lines of the reporters and of the views, prompts, notes on stderr. */
export type CliTextParams = {
	//// Help

	readonly 'cli.help.program': Empty;
	readonly 'cli.help.after-error': Empty;
	readonly 'cli.help.command': { readonly command: CliCommandName };
	readonly 'cli.help.argument': { readonly argument: CliArgumentName };
	readonly 'cli.help.option': { readonly option: CliOptionName };
	readonly 'cli.help.legend': { readonly entry: CliLegendEntry };

	//// Session

	readonly 'cli.session.duration': { readonly duration: string };
	readonly 'cli.session.interrupt': Empty;
	readonly 'cli.session.config-loaded': { readonly path: string; readonly durationMs: number; readonly loader: ConfigLoaderName };
	// `detail` — the rendered error
	readonly 'cli.session.log-failed': { readonly detail: string };
	readonly 'cli.session.log-path': { readonly path: string };
	readonly 'cli.session.without-question': { readonly commandLine: string };
	// `resources` — the types of `process.getActiveResourcesInfo()`, one per resource: `['Timeout', 'Timeout']`
	readonly 'cli.session.hanging-resources': { readonly resources: readonly string[] };
	readonly 'cli.query.phase': { readonly phase: CliQueryPhase };
	readonly 'cli.disconnect.closed': { readonly hostNames: readonly string[] };
	readonly 'cli.disconnect.none': Empty;
	readonly 'cli.prompt.choose-hosts': { readonly taskIds: readonly string[] };
	readonly 'cli.prompt.secret-note': Empty;
	readonly 'cli.option.empty-list': Empty;
	readonly 'cli.option.invalid-var': { readonly value: string };

	//// Reporters

	readonly 'cli.var-level': { readonly level: VarLevel };
	readonly 'cli.task.skip-reason': { readonly reason: TaskSkipReason };
	readonly 'cli.task.deferred': { readonly actionName: string };
	readonly 'cli.command.stopped': { readonly reason: CommandStopReason };
	readonly 'cli.step.error-ignored': Empty;
	readonly 'cli.plan.rejected': Empty;
	// `flow` — the name of the flow the plan runs
	readonly 'cli.plan.title': { readonly flow?: string };
	readonly 'cli.plan.confirmed': Empty;
	readonly 'cli.plan.var-function': Empty;
	readonly 'cli.plan.var-unset': Empty;
	readonly 'cli.report.title': Empty;
	readonly 'cli.report.tasks': Empty;
	// `actions` — the names, painted and joined
	readonly 'cli.report.deferred': { readonly actions: string };
	readonly 'cli.report.not-executed': { readonly name: string };
	readonly 'cli.report.slowest': Empty;
	readonly 'cli.report.preflight-failed': Empty;
	readonly 'cli.report.aborted': Empty;
	readonly 'cli.report.total-time': { readonly duration: string };
	readonly 'cli.host.connection': { readonly kept: boolean };
	readonly 'cli.host.connected': { readonly connection: string };
	readonly 'cli.host.connected-via': { readonly names: string; readonly connection: string; readonly jumps: string };
	readonly 'cli.host.jump-connection': { readonly name: string; readonly kept: boolean };
	readonly 'cli.host.connect-failed': Empty;
	readonly 'cli.host.connecting': { readonly endpoint: string; readonly jumpHost?: string };
	readonly 'cli.host.regular-connection': { readonly endpoint: string };
	readonly 'cli.host.not-answering': { readonly endpoint: string; readonly moved: string };
	readonly 'cli.host.rebooting': { readonly reasons: readonly TaskopText[] };
	readonly 'cli.host.rebooted': Empty;
	readonly 'cli.spinner.rebooting': Empty;
	readonly 'cli.spinner.connecting': Empty;

	//// Views

	readonly 'cli.vars.none': Empty;
	readonly 'cli.facts.not-queried': Empty;
	readonly 'cli.facts.group': { readonly group: FactGroupName };
	readonly 'cli.facts.field': { readonly field: FactField };
	readonly 'cli.facts.unknown': Empty;
	readonly 'cli.facts.none': Empty;
	readonly 'cli.facts.memory': { readonly total: string; readonly swap?: string };
	// `interfaceName` absent — no default route; `gateway` absent — the route is the interface itself
	readonly 'cli.facts.route': { readonly interfaceName?: string; readonly gateway?: string };
	readonly 'cli.facts.docker-version': { readonly version: string; readonly composeVersion?: string };
	readonly 'cli.facts.docker-drivers': { readonly logDriver: string; readonly storageDriver: string };
	readonly 'cli.list.open-connections': Empty;
	readonly 'cli.list.close-hint': Empty;
	readonly 'cli.list.via': { readonly name: string; readonly jumpHost: string };
	readonly 'cli.list.hosts': Empty;
	readonly 'cli.list.groups': Empty;
	// `hostNames` absent — the hosts are given at run time; `chosen` — chosen from these at run time
	readonly 'cli.list.task-hosts': { readonly hostNames?: readonly string[]; readonly chosen: boolean };
	// `hosts` — painted and joined
	readonly 'cli.list.flow-hosts': { readonly hosts: string };
	readonly 'cli.list.flows': Empty;
	readonly 'cli.list.tasks': Empty;
	readonly 'cli.list.root-tasks': Empty;
};

export type CliTextCode = keyof CliTextParams;

/** Every code of the CLI: its catalog has a text for each. */
export type CliCodes = CliErrorDetails & CliTextParams;

export type CliCode = keyof CliCodes;

export type CliText = CodedTextFrom<CliCodes>;
