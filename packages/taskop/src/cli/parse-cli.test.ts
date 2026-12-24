import { stripVTControlCharacters } from 'node:util';

import { resolveRunMode } from 'taskop-core/client';
import type { ConfigDefaults, RunMode, Selection } from 'taskop-core/client';
import { TestRunMode } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { SymbolsLegend } from '../views/index.ts';

import { Commands } from './commands/index.ts';
import type { RunCommandOptions } from './commands/run/run-command.types.ts';
import { parseCli } from './parse-cli.ts';
import { toRunMode } from './session/run-mode.ts';
import { selectionToArgs } from './session/selection-to-args.ts';
import { toSelection } from './session/to-selection.ts';

const Defaults: ConfigDefaults = {
	logDirectory: '.taskop/logs',
	// parallel hosts: disabled until implemented
	// parallel: 1,
	slowThresholdMs: 10_000,
};

const parseRun = (argv: readonly string[]): { selectors: readonly string[]; options: RunCommandOptions } => {
	const parsed = parseCli(argv, Commands, { writeOut: () => {}, writeErr: () => {} });

	if (parsed.kind === 'exit') {
		throw new Error(`could not parse ${argv.join(' ')}`);
	}

	return { selectors: parsed.args[0] as readonly string[], options: parsed.options };
};

describe('taskop run arguments', () => {
	it.each<[string, Selection]>([
		['only selectors', { selectors: ['base', 'docker:*'] }],
		['every selection field', {
			selectors: ['base:sshd', '*:ufw'],
			hosts: ['web1', 'public'],
			tags: ['security'],
			skipTags: ['slow', 'apt'],
			startAt: 'base:sshd',
			withDeps: true,
		}],
	])('selectionToArgs → CLI gives back the same Selection: %s', (_, selection) => {
		const { selectors, options } = parseRun(selectionToArgs(selection, TestRunMode));

		expect(toSelection(selectors, options)).toEqual(selection);
	});

	it('mode flags supported by the core round-trip as well', () => {
		const mode: RunMode = {
			...TestRunMode,
			check: true,
			diff: true,
			step: true,
			failFast: true,
			forceDeferred: true,
			bootstrap: true,
			preflightOnly: true,
			timeoutMs: 300_000,
			vars: { tables: 'public.users,public.orders', note: 'a=b' },
		};
		const { options } = parseRun(selectionToArgs({ selectors: ['base'] }, mode));

		expect(resolveRunMode(toRunMode(options), Defaults)).toEqual(mode);
	});

	it('--skip-preflight round-trips', () => {
		const mode: RunMode = { ...TestRunMode, skipPreflight: true };
		const { options } = parseRun(selectionToArgs({ selectors: ['base'] }, mode));

		expect(resolveRunMode(toRunMode(options), Defaults)).toEqual(mode);
	});

	it('--skip-preflight with --preflight-only is an argument error', () => {
		expect(parseCli(['run', 'base', '--skip-preflight', '--preflight-only'], Commands, { writeOut: () => {}, writeErr: () => {} }))
			.toEqual({ kind: 'exit', exitCode: 2 });
	});

	it('--var without `=` is an argument error', () => {
		expect(parseCli(['run', 'base', '--var', 'tables'], Commands, { writeOut: () => {}, writeErr: () => {} }))
			.toEqual({ kind: 'exit', exitCode: 2 });
	});

	it('lists are split by commas and may be repeated', () => {
		const { options } = parseRun(['run', 'base', '--hosts', 'web1, public', '--hosts', 'web2', '--tags', 'a,,b']);

		expect(options.hosts).toEqual(['web1', 'public', 'web2']);
		expect(options.tags).toEqual(['a', 'b']);
	});

	it.each([
		[['disconnect', '--hosts', '']],
		[['disconnect', '--hosts', ',']],
		[['run', 'base', '--hosts', ' , ']],
		[['run', 'base', '--tags', ',']],
		[['list', '--hosts', '']],
	])('an empty list is an argument error, not a missing flag: %j', (argv) => {
		expect(parseCli(argv, Commands, { writeOut: () => {}, writeErr: () => {} })).toEqual({ kind: 'exit', exitCode: 2 });
	});

	it('--timeout takes a duration with a unit', () => {
		const { options } = parseRun(['run', 'base', '--timeout', '5m']);

		expect(toRunMode(options).timeoutMs).toBe(300_000);
	});

	it('--slowest is off by default', () => {
		expect(parseRun(['run', 'base']).options.slowest).toBeUndefined();
		expect(parseRun(['run', 'base', '--slowest']).options.slowest).toBe(true);
	});

	// parallel hosts: disabled until implemented
	// it('the default parallelism comes from the config', () => {
	// 	expect(resolveRunMode(toRunMode({}), { ...Defaults, parallel: 3 }).parallel).toBe(3);
	// });
});

describe('help', () => {
	const helpOf = (argv: readonly string[], hasColors = false): string => {
		let text = '';

		parseCli(argv, Commands, { writeOut: (chunk) => (text += chunk), writeErr: () => {}, hasColors });

		return text;
	};

	it.each([[[]], [['--help']], [['run', '--help']]])('`taskop %s` ends with the legend of symbols', (argv) => {
		const text = helpOf(argv);

		expect(text).toContain(stripVTControlCharacters(SymbolsLegend));
		expect(text).toContain('  :reboot ........... a root task, without a module');
	});

	it.each([[[]], [['--help']], [['facts', '--help']]])('`taskop %s`: colors only on an output with them', (argv) => {
		const plain = helpOf(argv);
		const colored = helpOf(argv, true);

		expect(plain).toBe(stripVTControlCharacters(plain));
		expect(colored).not.toBe(plain);
		expect(stripVTControlCharacters(colored)).toBe(plain);
	});
});
