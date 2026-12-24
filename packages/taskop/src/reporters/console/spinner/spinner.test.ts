import { createRunState, reduceRunState } from 'taskop-core/client';
import type { RunEvent, RunEventInput, RunState } from 'taskop-core/client';
import { TestRunMode } from 'taskop-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { spinnerText } from './spinner-text.ts';
import { createSpinner } from './spinner.ts';

const ClearLine = '\r\u001B[2K';
const StartedAt = 1_000_000;

const reduce = (inputs: readonly RunEventInput[]): RunState =>
	inputs.reduce(
		(state, input) => reduceRunState(state, { ...input, runId: 'run-1', timestamp: StartedAt } as RunEvent),
		createRunState(),
	);

const plan = {
	selection: { selectors: ['base'] },
	tasks: [],
	hosts: [{ name: 'web1', taskIds: ['base:packages'] }],
	preflight: [],
	vars: [],
	warnings: [],
	errors: [],
};
const started: RunEventInput = { type: 'run.started', request: { kind: 'run', selection: plan.selection }, plan, mode: TestRunMode };
const taskStarted: RunEventInput = { type: 'task.started', hostName: 'web1', taskId: 'base:packages' };
const commandStarted: RunEventInput = {
	type: 'command.started',
	hostName: 'web1',
	taskId: 'base:packages',
	commandId: 1,
	command: 'apt-get install -y ufw',
	readOnly: false,
	transmittedViaStdin: false,
};

describe('spinnerText', () => {
	it('nothing before the run starts and after it finishes', () => {
		expect(spinnerText(createRunState(), StartedAt)).toBeUndefined();
		expect(spinnerText(reduce([started]), StartedAt)).toBeUndefined();
	});

	it('the running task, then its command with a live timer after the first second', () => {
		const state = reduce([started, taskStarted, commandStarted]);

		expect(spinnerText(reduce([started, taskStarted]), StartedAt)).toEqual({ owner: '[web1]', text: 'base:packages' });
		expect(spinnerText(state, StartedAt + 500)).toEqual({ owner: '[web1]', text: 'base:packages · $ apt-get install -y ufw' });
		expect(spinnerText(state, StartedAt + 12_300))
			.toEqual({ owner: '[web1]', text: 'base:packages · $ apt-get install -y ufw 12.3s' });
	});

	it('a named command by its name', () => {
		const state = reduce([started, taskStarted, { ...commandStarted, name: 'install ufw' } as RunEventInput]);

		expect(spinnerText(state, StartedAt)).toEqual({ owner: '[web1]', text: 'base:packages · install ufw' });
	});

	it('the owner painted by the console, like the lines of the host', () => {
		expect(spinnerText(reduce([started, taskStarted]), StartedAt, (hostName) => `<${hostName}>`))
			.toEqual({ owner: '<web1>', text: 'base:packages' });
	});

	it('connecting and preflight', () => {
		expect(spinnerText(reduce([started, { type: 'preflight.started', checkName: 'client-op' }]), StartedAt))
			.toEqual({ text: 'preflight client-op' });
		expect(spinnerText(
			reduce([started, {
				type: 'host.connecting',
				hostName: 'web1',
				connection: { host: '10.0.0.1' },
			}]),
			StartedAt,
		)).toEqual({ owner: '[web1]', text: 'connecting' });
	});

	it('hidden while a question is asked', () => {
		const state = reduce([started, taskStarted, {
			type: 'interaction.requested',
			requestId: 1,
			kind: 'confirm',
			message: 'Run it?',
			reason: 'dangerous',
		}]);

		expect(spinnerText(state, StartedAt)).toBeUndefined();
	});
});

describe('createSpinner', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	const createOutput = (columns?: number): { chunks: string[]; write: (text: string) => boolean; columns?: number } => {
		const chunks: string[] = [];

		return { chunks, write: (text) => chunks.push(text) > 0, columns };
	};

	it('writes lines above the spinner line and redraws it after them', () => {
		const output = createOutput();
		const spinner = createSpinner<string>({ output, text: (state) => ({ text: state }) });

		spinner.update('working');
		spinner.write('line\n');

		expect(output.chunks).toEqual(['◒ working', ClearLine, 'line\n', '◒ working']);
		spinner.stop();
	});

	it('the frame after the owner: in the column of the status symbols of the lines of the host', () => {
		const output = createOutput(24);
		const spinner = createSpinner<string>({ output, text: (state) => ({ owner: '[web1]', text: state }) });

		spinner.update('backups:files · download');

		// the owner counts towards the width too
		expect(output.chunks).toEqual(['[web1] ◒ backups:files…']);
		spinner.stop();
	});

	it('the owner in the color of the host: its color codes take no columns', () => {
		const output = createOutput(24);
		const spinner = createSpinner<string>({ output, text: (state) => ({ owner: '\u001B[36m[web1]\u001B[39m', text: state }) });

		spinner.update('backups:files · download');

		expect(output.chunks).toEqual(['\u001B[36m[web1]\u001B[39m ◒ backups:files…']);
		spinner.stop();
	});

	it('animates on a timer, reading the text of the last state on every frame', () => {
		const output = createOutput();
		let seconds = 0;
		const spinner = createSpinner<string>({ output, text: (state) => ({ text: `${state} ${seconds}s` }), intervalMs: 80 });

		spinner.update('working');
		seconds = 1;
		vi.advanceTimersByTime(80);
		seconds = 2;
		vi.advanceTimersByTime(80);

		expect(output.chunks).toEqual(['◒ working 0s', ClearLine, '◐ working 1s', ClearLine, '◓ working 2s']);
		spinner.stop();
	});

	it('draws nothing before the first state', () => {
		const output = createOutput();
		const spinner = createSpinner<string>({ output, text: (state) => ({ text: state }), intervalMs: 80 });

		vi.advanceTimersByTime(160);
		spinner.write('line\n');

		expect(output.chunks).toEqual(['line\n']);
		spinner.stop();
	});

	it('draws nothing without text and clears its line when stopped', () => {
		const output = createOutput();
		const spinner = createSpinner<string>({ output, text: (state) => (state === '' ? undefined : { text: state }) });

		spinner.update('working');
		spinner.update('');
		spinner.stop();
		vi.advanceTimersByTime(1000);

		expect(output.chunks).toEqual(['◒ working', ClearLine]);
	});

	it('truncates the text to the terminal width so that the line never wraps', () => {
		const output = createOutput(20);
		const spinner = createSpinner<string>({ output, text: (state) => ({ text: state }) });

		spinner.update('a very long line that will not fit');

		expect(output.chunks).toEqual(['◒ a very long line…']);
		spinner.stop();
	});

	it('draws tabs and line breaks of a command as spaces: a tab is wider than one column', () => {
		const output = createOutput(80);
		const spinner = createSpinner<string>({ output, text: (state) => ({ text: state }) });

		spinner.update(`$ docker inspect --format '{{.Name}}\t{{.State.Status}}'\r\n`);

		expect(output.chunks).toEqual([`◒ $ docker inspect --format '{{.Name}} {{.State.Status}}' `]);
		spinner.stop();
	});
});
