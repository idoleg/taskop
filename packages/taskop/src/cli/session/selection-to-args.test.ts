import { TestRunMode } from 'taskop-core/testing';
import { describe, expect, it } from 'vitest';

import { selectionToArgs, selectionToCommandLine } from './selection-to-args.ts';

describe('selectionToArgs', () => {
	it('a plain run: only the selectors', () => {
		expect(selectionToArgs({ selectors: ['base'] }, TestRunMode)).toEqual(['run', 'base']);
	});

	it('every selection field and mode flag', () => {
		expect(selectionToArgs({
			selectors: ['base:sshd', 'docker'],
			hosts: ['web1', 'public'],
			tags: ['security'],
			skipTags: ['slow', 'apt'],
			startAt: 'base:sshd',
			withDeps: true,
		}, {
			...TestRunMode,
			check: true,
			diff: true,
			step: true,
			failFast: true,
			forceDeferred: true,
			bootstrap: true,
			preflightOnly: true,
			skipPreflight: true,
			// parallel hosts: disabled until implemented
			// parallel: 2,
			timeoutMs: 300_000,
			vars: { sshPort: '2222' },
		})).toEqual([
			'run',
			'base:sshd',
			'docker',
			'--hosts', 'web1,public',
			'--tags', 'security',
			'--skip-tags', 'slow,apt',
			'--start-at', 'base:sshd',
			'--with-deps',
			'--check',
			'--diff',
			'--step',
			'--fail-fast',
			'--force-deferred',
			'--bootstrap',
			'--preflight-only',
			'--skip-preflight',
			// parallel hosts: disabled until implemented
			// '--parallel', '2',
			'--timeout', '300000ms',
			'--var', 'sshPort=2222',
		]);
	});

	it('omits empty lists', () => {
		expect(selectionToArgs({ selectors: ['base'], hosts: [], tags: [] }, TestRunMode)).toEqual(['run', 'base']);
	});
});

describe('selectionToCommandLine', () => {
	it('leaves plain arguments as they are', () => {
		expect(selectionToCommandLine({ selectors: ['docker:status'], hosts: ['web2'] }, TestRunMode))
			.toBe('taskop run docker:status --hosts web2');
	});

	it('quotes what a shell would expand', () => {
		expect(selectionToCommandLine({ selectors: ['docker:*', 'docker:restart!'], hosts: ['web1', 'web2'] }, TestRunMode))
			.toBe(`taskop run 'docker:*' 'docker:restart!' --hosts web1,web2`);
	});

	it('quotes a value of `--var`: it is any text', () => {
		expect(selectionToCommandLine({ selectors: ['base'] }, { ...TestRunMode, vars: { note: 'hello world' } }))
			.toBe(`taskop run base --var 'note=hello world'`);
	});
});
