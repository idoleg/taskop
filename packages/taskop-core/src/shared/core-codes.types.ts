import type { CodedTextFrom, TaskopText } from 'taskop-shell/errors';

// Type aliases, not interfaces, all through: details and params must fit `TextParams`, and an interface has no index
// signature. Only plain values, so the map lives in the lowest layer and every layer takes its codes from here.

// Where a value comes from, from the least specific level to the most specific: the later one wins.
// `default` — of the schema of a task or a check.
export type VarLevel = 'default' | 'config' | 'host' | 'cli';

// Who uses a host selector: `owner` is the task id, the name of the module, flow, group or check, or the host of a jump host.
export type HostsOwnerKind = 'flow' | 'group' | 'jump-host' | 'module' | 'preflight' | 'task';

export type NameSubject = 'flow' | 'group' | 'host' | 'module' | 'root-task' | 'task';

export type ContextKindName = 'deferred' | 'preflight' | 'run' | 'task';

// Who declares a var: a task (by its id) or a preflight check (by its name).
export type VarOwnerKind = 'preflight' | 'task';

// `node` — Node strips the types itself; `tsx` — for what Node can't load: `.js` imports of `.ts` files,
// syntax that can't be erased
export type FileConfigLoaderName = 'node' | 'tsx';

// `memory` — a config object, nothing is imported
export type ConfigLoaderName = FileConfigLoaderName | 'memory';

export type CommandStopReason = 'aborted' | 'timeout';

export type InteractionKind = 'confirm' | 'multiselect' | 'password' | 'select' | 'text' | 'values';

export type VarProblemParams = {
	readonly key: string;
	// `undefined` — nobody sets the var, or the value is not the reason
	readonly level?: VarLevel;
	readonly ownerKind: VarOwnerKind;
	readonly owner: string;
	// absent for a `--var` error: it is the same on every host, so it is shown once
	readonly hostName?: string;
	// inside the value of the var: `/0/port`
	readonly path?: string;
	// the message of TypeBox or of the `parse` of `cliVar`
	readonly detail?: TaskopText;
};

type Empty = Record<string, never>;

/** The texts of the declared vars that don't fit: `VarProblem`. */
export type VarProblemDetails = {
	readonly 'core.vars.missing': VarProblemParams;
	readonly 'core.vars.invalid': VarProblemParams;
	readonly 'core.vars.cli-parse': VarProblemParams;
	readonly 'core.vars.function-value': VarProblemParams;
};

export type VarProblem = CodedTextFrom<VarProblemDetails>;

/** The issues of the config and the errors of the plan: what `ConfigValidationError` and `PlanError` list. */
export type CoreIssueDetails = VarProblemDetails & {
	readonly 'core.config.invalid-name': { readonly subject: NameSubject; readonly name: string; readonly moduleName?: string };
	readonly 'core.config.reserved-name': { readonly name: string; readonly kind: 'group' | 'host' };
	readonly 'core.config.unregistered-host': {
		readonly kind: 'group' | 'host';
		readonly name: string;
		readonly ownerKind: HostsOwnerKind;
		readonly owner: string;
	};
	readonly 'core.config.invalid-duration': {
		readonly field: 'connectTimeout' | 'defaults.keepConnections';
		readonly hostName?: string;
		readonly value: string;
	};
	readonly 'core.config.empty-group': { readonly group: string };
	readonly 'core.config.all-hosts-in-groups': Empty;
	readonly 'core.config.local-host-in-hosts': Empty;
	readonly 'core.config.local-host-in-group': { readonly group: string };
	readonly 'core.config.duplicate-host-name': { readonly name: string };
	// parallel hosts: disabled until implemented
	// readonly 'core.config.defaults-parallel': Empty;
	readonly 'core.config.defaults-slow-threshold': Empty;
	readonly 'core.config.defaults-log-directory': Empty;
	readonly 'core.config.defaults-keep-connections': Empty;
	readonly 'core.config.empty-hosts': { readonly ownerKind: Exclude<HostsOwnerKind, 'group' | 'jump-host'>; readonly owner: string };
	readonly 'core.config.duplicate-task': { readonly taskId: string };
	readonly 'core.config.duplicate-module': { readonly module: string };
	readonly 'core.config.task-in-modules': { readonly taskIds: readonly string[] };
	readonly 'core.config.unknown-dependency': { readonly dependency: string; readonly taskId: string };
	readonly 'core.config.dependency-cycle': { readonly taskIds: readonly string[] };
	readonly 'core.config.flow-unknown-module': { readonly module: string; readonly flow: string };
	readonly 'core.config.flow-unknown-task': { readonly task: string; readonly flow: string };
	readonly 'core.config.flow-task-hosts': {
		readonly flow: string;
		readonly taskId: string;
		readonly taskHostNames: readonly string[];
		readonly hostNames: readonly string[];
	};
	readonly 'core.config.flow-order': { readonly flow: string; readonly taskId: string; readonly missing: readonly string[] };
	readonly 'core.config.empty-flow': { readonly flow: string };
	readonly 'core.config.duplicate-flow': { readonly flow: string };
	readonly 'core.config.preflight-without-run': { readonly check: string };
	readonly 'core.config.preflight-repeated': { readonly check: string; readonly moduleName?: string };
	readonly 'core.config.preflight-name-clash': { readonly check: string };
	readonly 'core.config.preflight-in-config-and-module': { readonly check: string };
	// `declaredKeys` empty — the plan declares no vars at all
	readonly 'core.vars.unknown-cli': { readonly key: string; readonly declaredKeys: readonly string[] };
	readonly 'core.plan.no-selectors': Empty;
	readonly 'core.plan.invalid-selector': { readonly selector: string };
	readonly 'core.plan.unmatched-selector': { readonly selector: string };
	readonly 'core.plan.not-local': { readonly taskIds: readonly string[] };
	readonly 'core.plan.unbound-tasks': { readonly taskIds: readonly string[] };
	readonly 'core.plan.choose-hosts': { readonly taskIds: readonly string[]; readonly hostNames: readonly string[] };
	readonly 'core.plan.unknown-start-at': { readonly runId: string };
	readonly 'core.plan.empty': Empty;
	readonly 'core.plan.flow-not-alone': { readonly selectors: readonly string[] };
	// `flows` — the flows of the config, with their prefix
	readonly 'core.plan.unknown-flow': { readonly flow: string; readonly flows: readonly string[] };
	readonly 'core.plan.flow-outside-hosts': {
		readonly flow: string;
		readonly hostNames: readonly string[];
		readonly selected: readonly string[];
	};
	readonly 'core.plan.local-host-unused': Empty;
	readonly 'core.plan.unknown-host': { readonly name: string };
};

export type CoreIssue = CodedTextFrom<CoreIssueDetails>;

/** The codes of the errors the core throws and the details of each. */
export type CoreThrownErrorDetails = {
	readonly 'core.config.validation': { readonly issues: readonly CoreIssue[] };
	readonly 'core.config.not-found': { readonly path: string };
	readonly 'core.config.load-failed': {
		readonly path: string;
		readonly loader: ConfigLoaderName;
		readonly detail: TaskopText;
		// the Node loader failed: the config may import `.js` instead of `.ts` or use syntax Node does not strip
		readonly suggestTsx: boolean;
	};
	readonly 'core.config.no-default-export': { readonly path: string };
	readonly 'core.config.import-by-path': { readonly parentPath: string; readonly specifier: string; readonly filePath: string };
	readonly 'core.vars.validation': { readonly errors: readonly VarProblem[] };
	readonly 'core.plan.rejected': { readonly errors: readonly CoreIssue[] };
	readonly 'core.plan.host-filter': { readonly errors: readonly CoreIssue[] };
	readonly 'core.context.expired': {
		readonly kind: ContextKindName;
		readonly hostName?: string;
		readonly taskId?: string;
		readonly actionName?: string;
	};
	readonly 'core.context.not-host': { readonly functionName: string };
	readonly 'core.context.unbound': Empty;
	readonly 'core.context.no-host-services': { readonly kind: ContextKindName };
	readonly 'core.core-copy.duplicate': {
		readonly firstPath: string;
		readonly firstVersion: string;
		readonly secondPath: string;
		readonly secondVersion: string;
	};
	readonly 'core.duration.invalid': { readonly value: string };
	readonly 'core.command.failed': {
		readonly commandName?: string;
		// masked
		readonly command: string;
		readonly exitCode: number | null;
		readonly stopReason?: CommandStopReason;
		// absent for a local command outside of a host
		readonly host?: string;
		// the end of stderr, where the reason is; `stderrCut` — the whole of it is in `stderr` and the run log
		readonly stderrTail: string;
		readonly stderrCut: boolean;
	};
	readonly 'core.command.read-only': { readonly phase: 'preflight' | 'run'; readonly command: string };
	readonly 'core.command.secret-argument': { readonly position: number; readonly kind: 'local' | 'remote' };
	readonly 'core.env.invalid-names': { readonly names: readonly string[] };
	readonly 'core.env.remote-secret-local': { readonly label: string };
	readonly 'core.env.secret-with-input': Empty;
	readonly 'core.connection.failed': {
		readonly hostName: string;
		readonly stderr: string;
		readonly stopReason?: CommandStopReason;
		readonly exitCode: number | null;
		// `sudo -n` failed: the user needs NOPASSWD in sudoers
		readonly sudoPassword: boolean;
	};
	readonly 'core.connection.regular-timeout': {
		readonly hostName: string;
		readonly endpoint: string;
		readonly timeout: string;
		readonly stderr: string;
		readonly stopReason?: CommandStopReason;
		readonly exitCode: number | null;
	};
	readonly 'core.connection.regular-rejected': { readonly hostName: string; readonly endpoint: string; readonly stderr: string };
	readonly 'core.connection.regular-host-key': {
		readonly hostName: string;
		readonly endpoint: string;
		// the name of the host in known_hosts, the fingerprint sent by the server and the line of the old key
		readonly knownHostsName?: string;
		readonly fingerprint?: string;
		readonly offending?: string;
	};
	readonly 'core.reboot.timeout': { readonly hostName: string; readonly timeout: string };
	readonly 'core.reboot.boot-timeout': { readonly hostName: string; readonly timeout: string };
	// `state` — what `systemctl is-system-running` printed, empty when nothing
	readonly 'core.reboot.boot-state': { readonly hostName: string; readonly state: string };
	readonly 'core.reboot.multiline-reason': { readonly reason: string };
	readonly 'core.programs.missing': { readonly programs: readonly string[]; readonly hostName: string; readonly by: string };
	readonly 'core.sync.failed': {
		readonly localDirectory: string;
		readonly destination: string;
		readonly stderr: string;
		readonly exitCode: number | null;
	};
	readonly 'core.ssh.no-socket-directory': { readonly maxLength: number; readonly candidates: readonly string[] };
	readonly 'core.ssh.unsafe-endpoint': { readonly host?: string; readonly user?: string };
	readonly 'core.rsync.unsafe-path': { readonly path: string };
	readonly 'core.interaction.required': {
		readonly kind: InteractionKind;
		readonly message: TaskopText;
		readonly reason?: string;
		readonly hostName?: string;
		readonly taskId?: string;
		readonly hint: TaskopText;
	};
	readonly 'core.run.finished': { readonly runId: string };
	readonly 'core.facade.memory-in-worker': Empty;
	readonly 'core.facade.worker-unsupported': Empty;
	readonly 'core.facade.reload-unsupported': Empty;
};

/** Every error code of the core: thrown errors and the items of the lists of errors. `taskop` has a text for each. */
export type CoreErrorDetails = CoreIssueDetails & CoreThrownErrorDetails;

export type CoreErrorCode = keyof CoreErrorDetails;

export type CoreThrownErrorCode = keyof CoreThrownErrorDetails;

/** Every other text of the core: warnings of the plan, its own log messages, questions and their options. */
export type CoreTextParams = {
	readonly 'core.plan.nothing-to-confirm': { readonly selector: string; readonly flow: boolean };
	readonly 'core.plan.missing-dependencies': { readonly taskId: string; readonly missing: readonly string[] };
	readonly 'core.plan.excluded-task': {
		readonly taskId: string;
		readonly hostNames: readonly string[];
		readonly selected: readonly string[];
	};
	readonly 'core.plan.dependency-moved': { readonly dependencyId: string; readonly taskId: string };
	readonly 'core.log.close-failed': { readonly detail: string };
	readonly 'core.log.preflight-skipped': { readonly checks: readonly string[] };
	readonly 'core.log.listener-failed': { readonly eventType: string; readonly error: TaskopText };
	readonly 'core.log.error-ignored': { readonly error: TaskopText };
	readonly 'core.log.short-secret': { readonly minLength: number };
	readonly 'core.log.failed-units': { readonly units: readonly string[] };
	readonly 'core.log.reboot-declined': Empty;
	readonly 'core.log.undeclared-var': { readonly key: string };
	// a rejection nobody awaited, caused by the end of its context: a `log` warning of the run (`AbandonedWork`)
	readonly 'core.context.abandoned-work': {
		readonly kind: ContextKindName;
		readonly hostName?: string;
		readonly taskId?: string;
		readonly actionName?: string;
		readonly error: TaskopText;
	};
	readonly 'core.reboot.kernel': Empty;
	readonly 'core.ask.reboot': { readonly hostName: string; readonly reasons: readonly TaskopText[] };
	readonly 'core.ask.dangerous-task': { readonly runId: string; readonly hostName: string };
	readonly 'core.ask.dangerous-task-hint': { readonly taskId: string };
	readonly 'core.ask.step': { readonly runId: string; readonly hostName: string };
	readonly 'core.ask.step-run': Empty;
	readonly 'core.ask.step-skip': Empty;
	readonly 'core.ask.step-abort': Empty;
	readonly 'core.ask.step-abort-hint': Empty;
	readonly 'core.ask.step-hint': Empty;
	readonly 'core.ask.confirm-hint': Empty;
	readonly 'core.ask.select-hint': Empty;
	readonly 'core.ask.input-hint': Empty;
	readonly 'core.ask.values-hint': Empty;
};

export type CoreTextCode = keyof CoreTextParams;

export type CoreText = CodedTextFrom<CoreTextParams>;
