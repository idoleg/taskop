import { CoreError } from 'taskop-core/client';
import type { CoreErrorDetails, CoreTextParams } from 'taskop-core/client';
import type { OperationsCodes } from 'taskop-operations';
import type { ShellErrorDetails } from 'taskop-shell/errors';
import { describe, expect, it } from 'vitest';

import type { CliCodes } from './cli-codes.types.ts';
import { CliError } from './cli-error.ts';
import { CliMessages } from './cli.messages.ts';
import { CoreMessages } from './core.messages.ts';
import { OperationsMessages } from './operations.messages.ts';
import { cliText, renderError, renderText } from './render-text.ts';
import { ShellMessages } from './shell.messages.ts';

type Samples<ParamsByCode> = { readonly [Code in keyof ParamsByCode]: ParamsByCode[Code] };

const output = { command: 'df', hostName: 'web1' };
const varParams = { key: 'port', level: 'host', ownerKind: 'task', owner: 'base:ufw', hostName: 'web1', detail: 'must be number' } as const;
const issue = { code: 'core.plan.empty', params: {} } as const;

// a sample for every code: a code without one is a type error here, a code without a text — in the catalog
const ShellSamples: Samples<ShellErrorDetails> = {
	'shell.output.not-json': { ...output, line: 2 },
	'shell.output.schema': { ...output, errors: '/size: expected number' },
	'shell.output.few-fields': { ...output, line: 2, columns: 6 },
	'shell.output.not-number': { ...output, field: 'size' },
	'shell.output.passwd-fields': { ...output, fields: 5 },
	'shell.output.missing-field': { ...output, field: 'owner' },
	'shell.output.missing-port': { ...output, line: 3 },
	'shell.output.unit-blocks': { ...output, blocks: 1, units: 2 },
	'shell.output.empty-boot-id': output,
	'shell.output.no-size-line': output,
	'shell.output.no-sha256': output,
	'shell.output.no-reboot-mark': output,
	'shell.output.no-filesystem': output,
	'shell.output.uname-fields': output,
	'shell.output.no-passwd-or-group': output,
	'shell.interpolation.single-quotes': { position: 1 },
	'shell.interpolation.comment': { position: 1 },
	'shell.interpolation.heredoc': { position: 1 },
	'shell.interpolation.backticks': { position: 1 },
	'shell.interpolation.escaped': { position: 1 },
	'shell.interpolation.dollar': { position: 1 },
	'shell.interpolation.tilde': { position: 1 },
	'shell.interpolation.arithmetic': { position: 1 },
	'shell.interpolation.parameter-expansion': { position: 1 },
	'shell.interpolation.case': { position: 1 },
	'shell.interpolation.unknown': { position: 1 },
	'shell.value.nul': { position: 1 },
	'shell.value.type': { position: 1, type: 'object' },
	'shell.programs.invalid-names': { names: ['ss; rm'] },
	'shell.archive.invalid-path': { path: '../etc' },
};

const CoreSamples: Samples<CoreErrorDetails & CoreTextParams> = {
	'core.vars.missing': { ...varParams, detail: undefined },
	'core.vars.invalid': { ...varParams, level: 'cli', hostName: undefined },
	// `--var` is the same on every host: no host in the text
	'core.vars.cli-parse': { ...varParams, level: 'cli', hostName: undefined, detail: 'a list expected' },
	'core.vars.function-value': { ...varParams, detail: undefined },
	'core.vars.unknown-cli': { key: 'databse', declaredKeys: ['database'] },
	'core.vars.validation': { errors: [{ code: 'core.vars.missing', params: varParams }] },
	'core.config.invalid-name': { subject: 'task', name: 'ssh*', moduleName: 'base' },
	'core.config.reserved-name': { name: 'all', kind: 'host' },
	'core.config.unregistered-host': { kind: 'host', name: 'web3', ownerKind: 'task', owner: 'base:sshd' },
	'core.config.invalid-duration': { field: 'connectTimeout', hostName: 'slow', value: 'soon' },
	'core.config.empty-group': { group: 'staging' },
	'core.config.all-hosts-in-groups': {},
	'core.config.local-host-in-hosts': {},
	'core.config.local-host-in-group': { group: 'laptops' },
	'core.config.duplicate-host-name': { name: 'web1' },
	// parallel hosts: disabled until implemented
	// 'core.config.defaults-parallel': {},
	'core.config.defaults-slow-threshold': {},
	'core.config.defaults-log-directory': {},
	'core.config.defaults-keep-connections': {},
	'core.config.empty-hosts': { ownerKind: 'module', owner: 'docker' },
	'core.config.duplicate-task': { taskId: 'base:sshd' },
	'core.config.duplicate-module': { module: 'base' },
	'core.config.task-in-modules': { taskIds: ['first:shared', 'second:shared'] },
	'core.config.unknown-dependency': { dependency: 'orphan', taskId: 'base:sshd' },
	'core.config.dependency-cycle': { taskIds: ['base:first', 'base:second', 'base:first'] },
	'core.config.flow-unknown-module': { module: 'stray', flow: 'edge' },
	'core.config.flow-unknown-task': { task: 'stray', flow: 'edge' },
	'core.config.flow-task-hosts': { flow: 'edge', taskId: 'base:ufw', taskHostNames: ['web1'], hostNames: ['edge'] },
	'core.config.flow-order': { flow: 'edge', taskId: 'base:sshd', missing: ['base:packages'] },
	'core.config.empty-flow': { flow: 'edge' },
	'core.config.duplicate-flow': { flow: 'edge' },
	'core.config.preflight-without-run': { check: 'empty' },
	'core.config.preflight-repeated': { check: 'compose', moduleName: 'deploy' },
	'core.config.preflight-name-clash': { check: 'compose' },
	'core.config.preflight-in-config-and-module': { check: 'compose' },
	'core.config.validation': { issues: [issue] },
	'core.config.not-found': { path: 'taskop.config.ts' },
	'core.config.load-failed': { path: 'taskop.config.ts', loader: 'node', detail: 'Cannot find module', suggestTsx: true },
	'core.config.no-default-export': { path: 'taskop.config.ts' },
	'core.config.import-by-path': { parentPath: 'taskop.config.ts', specifier: '../other/index.ts', filePath: '/other/index.ts' },
	'core.plan.no-selectors': {},
	'core.plan.invalid-selector': { selector: 'base:' },
	'core.plan.unmatched-selector': { selector: 'bsae' },
	'core.plan.not-local': { taskIds: [':reboot'] },
	'core.plan.unbound-tasks': { taskIds: [':reboot'] },
	'core.plan.choose-hosts': { taskIds: ['docker:status'], hostNames: ['web1', 'web2'] },
	'core.plan.unknown-start-at': { runId: 'base:sshd' },
	'core.plan.empty': {},
	'core.plan.flow-not-alone': { selectors: ['@setup', 'base'] },
	'core.plan.unknown-flow': { flow: '@setup-web', flows: ['@setup-edge'] },
	'core.plan.flow-outside-hosts': { flow: '@setup-edge', hostNames: ['edge'], selected: ['web1'] },
	'core.plan.local-host-unused': {},
	'core.plan.unknown-host': { name: 'web9' },
	'core.plan.rejected': { errors: [issue] },
	'core.plan.host-filter': { errors: [{ code: 'core.plan.unknown-host', params: { name: 'web9' } }] },
	'core.plan.nothing-to-confirm': { selector: 'base:ufw!', flow: false },
	'core.plan.missing-dependencies': { taskId: 'base:sshd', missing: ['base:packages'] },
	'core.plan.excluded-task': { taskId: 'special:only', hostNames: ['web2'], selected: ['web1'] },
	'core.plan.dependency-moved': { dependencyId: 'base:packages', taskId: 'docker:install' },
	'core.context.expired': { kind: 'task', hostName: 'web1', taskId: 'base:sshd' },
	'core.context.abandoned-work': { kind: 'task', hostName: 'web1', taskId: 'base:sshd', error: 'The operation was aborted' },
	'core.context.not-host': { functionName: 'hostMemo' },
	'core.context.unbound': {},
	'core.context.no-host-services': { kind: 'run' },
	'core.core-copy.duplicate': { firstPath: '/a', firstVersion: '0.1.0', secondPath: '/b', secondVersion: '0.2.0' },
	'core.duration.invalid': { value: 'soon' },
	'core.run.finished': { runId: 'run-1' },
	'core.facade.memory-in-worker': {},
	'core.facade.worker-unsupported': {},
	'core.facade.reload-unsupported': {},
	'core.command.failed': {
		commandName: 'systemctl show',
		command: 'systemctl show docker',
		exitCode: 3,
		host: 'web1',
		stderrTail: 'no such unit',
		stderrCut: true,
	},
	'core.command.read-only': { phase: 'preflight', command: 'touch /tmp/x' },
	'core.command.secret-argument': { position: 1, kind: 'local' },
	'core.env.invalid-names': { names: ['MY-NAME'] },
	'core.env.remote-secret-local': { label: 'server-op:url' },
	'core.env.secret-with-input': {},
	'core.programs.missing': { programs: ['openssl'], hostName: 'web1', by: 'probe.certificate' },
	'core.sync.failed': { localDirectory: './dumps', destination: 'web1:/root', stderr: 'denied', exitCode: 23 },
	'core.ssh.no-socket-directory': { maxLength: 104, candidates: ['/tmp'] },
	'core.ssh.unsafe-endpoint': { host: '-oProxyCommand=x' },
	'core.rsync.unsafe-path': { path: '/srv/my app' },
	'core.connection.failed': { hostName: 'web1', stderr: 'Connection refused', exitCode: 255, sudoPassword: true },
	'core.connection.regular-timeout': {
		hostName: 'web1',
		endpoint: 'web1:2222',
		timeout: '1m',
		stderr: '',
		stopReason: 'timeout',
		exitCode: null,
	},
	'core.connection.regular-rejected': { hostName: 'web1', endpoint: 'web1:2222', stderr: 'Permission denied' },
	'core.connection.regular-host-key': {
		hostName: 'web1',
		endpoint: 'web1:2222',
		knownHostsName: '[web1]:2222',
		fingerprint: 'SHA256:abc',
		offending: '/home/me/.ssh/known_hosts:3',
	},
	'core.reboot.timeout': { hostName: 'web1', timeout: '5m' },
	'core.reboot.boot-timeout': { hostName: 'web1', timeout: '5m' },
	'core.reboot.boot-state': { hostName: 'web1', state: 'degraded' },
	'core.reboot.multiline-reason': { reason: 'a\nb' },
	'core.reboot.kernel': {},
	'core.interaction.required': {
		kind: 'confirm',
		message: { code: 'core.ask.reboot', params: { hostName: 'web1', reasons: [{ code: 'core.reboot.kernel', params: {} }] } },
		reason: 'kernel',
		hostName: 'web1',
		hint: { code: 'core.ask.confirm-hint', params: {} },
	},
	'core.ask.reboot': { hostName: 'web1', reasons: ['sshd config'] },
	'core.ask.dangerous-task': { runId: 'base:sshd', hostName: 'web1' },
	'core.ask.dangerous-task-hint': { taskId: 'base:sshd' },
	'core.ask.step': { runId: 'base:sshd', hostName: 'web1' },
	'core.ask.step-run': {},
	'core.ask.step-skip': {},
	'core.ask.step-abort': {},
	'core.ask.step-abort-hint': {},
	'core.ask.step-hint': {},
	'core.ask.confirm-hint': {},
	'core.ask.select-hint': {},
	'core.ask.input-hint': {},
	'core.ask.values-hint': {},
	'core.log.close-failed': { detail: 'EPIPE' },
	'core.log.preflight-skipped': { checks: ['secrets', 'disk'] },
	'core.log.listener-failed': { eventType: 'task.started', error: 'boom' },
	'core.log.error-ignored': { error: { code: 'core.duration.invalid', params: { value: 'soon' } } },
	'core.log.short-secret': { minLength: 4 },
	'core.log.failed-units': { units: ['broken.service'] },
	'core.log.reboot-declined': {},
	'core.log.undeclared-var': { key: 'retries' },
};

const op = { name: 'op' };
const block = { path: '/etc/hosts', begin: '# BEGIN taskop', end: '# END taskop' };

const OperationsSamples: Samples<OperationsCodes> = {
	'operations.user.key-private': { position: 1 },
	'operations.user.key-multiline': { position: 1 },
	'operations.user.key-not-a-line': { position: 2 },
	'operations.user.key-broken': { position: 1, type: 'ssh-ed25519' },
	'operations.one-password.read-failed': { reference: 'op://vault/item/field', detail: 'item not found' },
	'operations.apt.invalid-repository-name': { name: 'docker ce', pattern: '/^[a-z0-9-]+$/' },
	'operations.docker.invalid-env-names': { owner: 'docker run', names: ['1BAD'] },
	'operations.docker.unquotable-env-values': { names: ['TOKEN'] },
	'operations.docker.secret-env-without-command': {},
	'operations.docker.empty-exec-command': { service: 'web' },
	'operations.docker.multiline-secret-env': {},
	'operations.docker.compose-plan-failed': { projectDirectory: '/srv/app', detail: 'no such service: web' },
	'operations.docker.local-not-running': {},
	'operations.docker.multiline-login-user': {},
	'operations.env-secrets.missing': { name: 'app', variables: ['DB_PASSWORD'] },
	'operations.env-secrets.declared-late': { name: 'app', variable: 'DB_PASSWORD' },
	'operations.file.not-found': { path: '/etc/hosts', operation: 'file.block' },
	'operations.file.not-directory': { path: '/srv/app' },
	'operations.file.tree-outside-paths': { paths: ['../etc'] },
	'operations.file.tree-duplicate-paths': { paths: ['config.yml'] },
	'operations.file.pick-relative-root': { root: 'backups' },
	'operations.file.pick-unreadable-root': { root: '/backups', detail: 'EACCES' },
	'operations.file.pick-nothing': { root: '/backups' },
	'operations.file.pick-outside-root': { path: '/etc', root: '/backups' },
	'operations.file.block-invalid-name': { name: 'a\nb' },
	'operations.file.block-invalid-comment': { comment: '' },
	'operations.file.block-end-without-begin': block,
	'operations.file.block-begin-without-end': block,
	'operations.file.block-content-markers': { name: 'hosts' },
	'operations.hostname.invalid-name': { name: 'pi_5' },
	'operations.one-password.missing-value': { reference: 'op://vault/item/field' },
	'operations.one-password.not-signed-in': { ...op, detail: 'not signed in' },
	'operations.one-password.load-failed': {
		...op,
		failures: [{ code: 'operations.one-password.read-failed', params: { reference: 'op://vault/item/field', detail: '' } }],
	},
	'operations.one-password.declared-late': { ...op, reference: 'op://vault/item/field' },
	'operations.one-password.undeclared-template': { ...op, path: 'templates/app.env' },
	'operations.one-password.op-missing': { ...op, hostName: 'web1' },
	'operations.one-password.token-unreadable': { ...op, path: '/etc/op/token', hostName: 'web1' },
	'operations.one-password.connect-unreachable': { ...op, url: 'http://op:8080', hostName: 'web1', detail: 'connection refused' },
	'operations.one-password.remote-not-signed-in': { ...op, hostName: 'web1', detail: 'invalid token' },
	'operations.one-password.unreadable-keys': { ...op, hostName: 'web1', references: ['op://vault/item/field'] },
	'operations.sysctl.invalid-file-name': { name: '../net' },
	'operations.sysctl.empty-values': { name: 'net' },
	'operations.sysctl.invalid-keys': { name: 'net', keys: ['net ipv4'] },
	'operations.sysctl.multiline': { name: 'net', keys: ['net.core.somaxconn'], comment: true },
	'operations.user.invalid-name': { name: 'Root' },
	'operations.user.invalid-keys': { problems: [{ code: 'operations.user.key-private', params: { position: 1 } }] },
	'operations.wait.timeout': { attempts: 10 },
	'operations.archive.size': { path: '/tmp/app.tar.gz', bytes: 2048 },
	'operations.archive.content-hash': { path: '/srv/app', files: 3, sha256: 'abc123' },
	'operations.docker.dry-run-failed': { detail: 'pull access denied' },
	'operations.docker.registry-unchecked': { images: ['ghcr.io/app:latest'] },
	'operations.docker.compose-plan-title': { projectDirectory: '/srv/app' },
	'operations.docker.column-action': {},
	'operations.docker.column-kind': {},
	'operations.docker.column-name': {},
	'operations.docker.column-reasons': {},
	'operations.docker.change-action': { action: 'recreate' },
	'operations.docker.change-kind': { kind: 'container' },
	'operations.docker.change-reasons': { reasons: ['image', 'config'] },
	'operations.file.pick-unreadable': { directory: '/backups/old', detail: 'EACCES' },
	'operations.file.pick-up': {},
	'operations.file.pick-here': {},
	'operations.file.pick-symlink': { modifiedAt: '2026-12-20 10:00' },
	'operations.ufw.unmanaged-rule': { line: '8080/tcp ALLOW Anywhere' },
	'operations.ufw.protected-rule': { port: 22, rule: 'ufw deny 22/tcp' },
};

const CliSamples: Samples<CliCodes> = {
	'cli.config.not-found': { fileName: 'taskop.config.ts', cwd: '/srv' },
	'cli.prompt.cancelled': { message: 'Run base:sshd?' },
	'cli.reporter.other-run': { shownRunId: 'run-1', otherRunId: 'run-2' },
	'cli.help.program': {},
	'cli.help.after-error': {},
	'cli.help.command': { command: 'run' },
	'cli.help.argument': { argument: 'run-selectors' },
	'cli.help.option': { option: 'with-deps' },
	'cli.help.legend': { entry: 'selectors' },
	'cli.session.duration': { duration: '1.2s' },
	'cli.session.interrupt': {},
	'cli.session.config-loaded': { path: 'taskop.config.ts', durationMs: 120, loader: 'node' },
	'cli.session.log-failed': { detail: 'EACCES' },
	'cli.session.log-path': { path: '.taskop/logs/run.jsonl' },
	'cli.session.without-question': { commandLine: 'taskop run docker:status --hosts web2' },
	'cli.session.hanging-resources': { resources: ['Timeout', 'Timeout', 'TCPSocketWrap'] },
	'cli.query.phase': { phase: 'facts' },
	'cli.disconnect.closed': { hostNames: ['web1'] },
	'cli.disconnect.none': {},
	'cli.prompt.choose-hosts': { taskIds: ['docker:status'] },
	'cli.prompt.secret-note': {},
	'cli.option.empty-list': {},
	'cli.option.invalid-var': { value: 'port' },
	'cli.var-level': { level: 'config' },
	'cli.task.skip-reason': { reason: 'declined' },
	'cli.task.deferred': { actionName: 'restart-ssh' },
	'cli.command.stopped': { reason: 'timeout' },
	'cli.step.error-ignored': {},
	'cli.plan.rejected': {},
	'cli.plan.title': { flow: 'setup-web1' },
	'cli.plan.confirmed': {},
	'cli.plan.var-function': {},
	'cli.plan.var-unset': {},
	'cli.report.title': {},
	'cli.report.tasks': {},
	'cli.report.deferred': { actions: 'restart-ssh' },
	'cli.report.not-executed': { name: 'restart-ssh' },
	'cli.report.slowest': {},
	'cli.report.preflight-failed': {},
	'cli.report.aborted': {},
	'cli.report.total-time': { duration: '28.6s' },
	'cli.host.connection': { kept: true },
	'cli.host.connected': { connection: 'new connection' },
	'cli.host.connected-via': { names: 'web1', connection: 'new connection', jumps: 'web1: already open' },
	'cli.host.jump-connection': { name: 'web1', kept: false },
	'cli.host.connect-failed': {},
	'cli.host.connecting': { endpoint: 'root@10.0.0.2', jumpHost: 'web1' },
	'cli.host.regular-connection': { endpoint: 'root@10.0.0.1:2222' },
	'cli.host.not-answering': { endpoint: 'root@10.0.0.1:22', moved: 'switching' },
	'cli.host.rebooting': { reasons: ['eeprom', { code: 'core.log.reboot-declined', params: {} }] },
	'cli.host.rebooted': {},
	'cli.spinner.rebooting': {},
	'cli.spinner.connecting': {},
	'cli.vars.none': {},
	'cli.facts.not-queried': {},
	'cli.facts.group': { group: 'hardware' },
	'cli.facts.field': { field: 'root-fs' },
	'cli.facts.unknown': {},
	'cli.facts.none': {},
	'cli.facts.memory': { total: '8.0 GB', swap: '512.0 MB' },
	'cli.facts.route': { interfaceName: 'eth0', gateway: '192.168.1.1' },
	'cli.facts.docker-version': { version: '28.3.0', composeVersion: '2.39.1' },
	'cli.facts.docker-drivers': { logDriver: 'journald', storageDriver: 'overlay2' },
	'cli.list.open-connections': {},
	'cli.list.close-hint': {},
	'cli.list.via': { name: 'web2', jumpHost: 'web1' },
	'cli.list.hosts': {},
	'cli.list.groups': {},
	'cli.list.task-hosts': { hostNames: ['web1'], chosen: true },
	'cli.list.flow-hosts': { hosts: 'web1' },
	'cli.list.flows': {},
	'cli.list.tasks': {},
	'cli.list.root-tasks': {},
};

// Params a text doesn't print as they are: a value of a union that picks a label or a wording, a number formatted,
// a string quoted as JSON, an exit code shown only without stderr.
const NotPrinted: Readonly<Record<string, readonly string[]>> = {
	'core.vars.missing': ['ownerKind', 'level'],
	'core.vars.invalid': ['ownerKind', 'level'],
	'core.vars.cli-parse': ['ownerKind', 'level'],
	'core.vars.function-value': ['ownerKind', 'level'],
	'core.command.read-only': ['phase'],
	'core.command.secret-argument': ['kind'],
	'core.sync.failed': ['exitCode'],
	'core.connection.failed': ['exitCode'],
	'core.reboot.multiline-reason': ['reason'],
	'core.interaction.required': ['kind'],
	'operations.file.block-invalid-name': ['name'],
	'operations.archive.size': ['bytes'],
	'cli.help.command': ['command'],
	'cli.help.argument': ['argument'],
	'cli.help.option': ['option'],
	'cli.help.legend': ['entry'],
	'cli.query.phase': ['phase'],
	'cli.var-level': ['level'],
	'cli.task.skip-reason': ['reason'],
	'cli.command.stopped': ['reason'],
	'cli.facts.group': ['group'],
	'cli.facts.field': ['field'],
};

const codedSamples = [
	...Object.entries(ShellSamples),
	...Object.entries(CoreSamples),
	...Object.entries(OperationsSamples),
	...Object.entries(CliSamples),
];

describe('renderText', () => {
	it('every code of the catalogs has a sample', () => {
		expect(Object.keys(ShellSamples).sort()).toEqual(Object.keys(ShellMessages).sort());
		expect(Object.keys(CoreSamples).sort()).toEqual(Object.keys(CoreMessages).sort());
		expect(Object.keys(OperationsSamples).sort()).toEqual(Object.keys(OperationsMessages).sort());
		expect(Object.keys(CliSamples).sort()).toEqual(Object.keys(CliMessages).sort());
	});

	it('the codes of the catalogs don\'t overlap', () => {
		const catalogs = [ShellMessages, CoreMessages, OperationsMessages, CliMessages];
		const codes = catalogs.flatMap((catalog) => Object.keys(catalog));

		expect(new Set(codes).size).toBe(codes.length);
	});

	it.each(codedSamples)('renders %s', (code, params) => {
		const text = renderText({ code, params });

		expect(text).not.toBe('');
		expect(text).not.toContain(code);
		expect(text).not.toContain('undefined');
		expect(text).not.toContain('[object Object]');
	});

	it.each(codedSamples)('%s shows every value of its params', (code, params) => {
		const text = renderText({ code, params });
		const exempt = NotPrinted[code] ?? [];
		const values = Object.entries(params)
			.filter(([key]) => !exempt.includes(key))
			.flatMap(([, value]) => (Array.isArray(value) ? value : [value]))
			.filter((value) => typeof value === 'string' || typeof value === 'number')
			.map(String);

		values.forEach((value) => {
			expect(text).toContain(value);
		});
	});

	it('a value of a union the catalog doesn\'t know yet is shown as it is', () => {
		const newer = (code: string, params: Record<string, string | string[]>): string => renderText({ code, params });

		expect(newer('operations.docker.change-action', { action: 'pause' })).toBe('pause');
		expect(newer('operations.docker.change-reasons', { reasons: ['image', 'secret'] })).toBe('image, secret');
		expect(newer('cli.task.skip-reason', { reason: 'cancelled' })).toBe('cancelled');
		expect(newer('cli.var-level', { level: 'env' })).toBe('env');
		expect(newer('cli.help.option', { option: 'toString' })).toBe('toString');
	});

	it('a string of user code is shown as is', () => {
		expect(renderText('Which tables?')).toBe('Which tables?');
	});

	it('nested texts render too', () => {
		const error = { code: 'core.duration.invalid', params: { value: 'soon' } };

		expect(renderText({ code: 'core.log.error-ignored', params: { error } })).toContain('Invalid duration «soon»');
	});

	it('an unknown code shows the code with its params', () => {
		expect(renderText({ code: 'next.unknown', params: { value: 1 } })).toBe('next.unknown {"value":1}');
	});

	it('cliText renders a code of the CLI, a code without params takes none', () => {
		expect(cliText('cli.disconnect.none')).toBe('No open connections');
		expect(cliText('cli.disconnect.closed', { hostNames: ['web1', 'web2'] })).toBe('Connections closed: web1, web2');
	});
});

describe('renderError', () => {
	it('a coded error, thrown or serialized, renders by its code', () => {
		const error = new CoreError('core.duration.invalid', { value: 'soon' });

		expect(renderError(error)).toContain('Invalid duration «soon»');
		expect(renderError({ name: error.name, message: error.message, code: error.code, details: error.details }))
			.toContain('Invalid duration «soon»');
	});

	it('an error without a code renders its message', () => {
		expect(renderError(new Error('key not found'))).toBe('key not found');
		expect(renderError({ name: 'Error', message: 'boom' })).toBe('boom');
		expect(renderError('plain')).toBe('plain');
	});

	it('an error of the CLI renders by its catalog, the nested question too', () => {
		const message = { code: 'cli.prompt.choose-hosts', params: { taskIds: ['docker:status'] } };
		const error = new CliError('cli.prompt.cancelled', { message });

		expect(error.message).toBe('cli.prompt.cancelled');
		expect(renderError(error)).toBe('Question cancelled: On which hosts to run docker:status?');
	});

	it('a system error of Node or commander has a code, not a coded one: its message is the text', () => {
		const system = Object.assign(new Error('ENOENT: no such file or directory, open \'/var/log/taskop\''), { code: 'ENOENT' });

		expect(renderError(system)).toBe('ENOENT: no such file or directory, open \'/var/log/taskop\'');
		expect(renderError({ name: 'CommanderError', message: 'unknown option \'--x\'', code: 'commander.unknownOption' }))
			.toBe('unknown option \'--x\'');
	});

	it('the cause chain follows the error, thrown or serialized', () => {
		const failed = new CoreError('core.duration.invalid', { value: 'soon' });
		const thrown = new Error('Failed to restore dump.sql', { cause: failed });
		const serialized = {
			name: 'Error',
			message: 'Failed to restore dump.sql',
			cause: { name: 'CoreError', message: failed.message, code: failed.code, details: failed.details },
		};
		const expected = [
			'Failed to restore dump.sql',
			'  caused by CoreError: Invalid duration «soon»: expected a number with a unit ms, s, m or h, e.g. \'5m\'',
		].join('\n');

		expect(renderError(thrown)).toBe(expected);
		expect(renderError(serialized)).toBe(expected);
	});

	it('a cause the error already quotes is not repeated', () => {
		const error = new Error('Failed to load: Cannot find module x', { cause: new Error('Cannot find module x') });

		expect(renderError(error)).toBe('Failed to load: Cannot find module x');
	});
});
