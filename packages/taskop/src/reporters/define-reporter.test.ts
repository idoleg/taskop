import type { RunEvent } from 'taskop-core/client';
import { describe, expect, it } from 'vitest';

import { defineReporter } from './define-reporter.ts';
import type { RunEventSource } from './define-reporter.ts';

const event = { type: 'run.created', runId: 'run-1' } as RunEvent;

const createSource = (): RunEventSource & { emit: () => void } => {
	const listeners = new Set<(event: RunEvent) => void>();

	return {
		subscribe: (listener) => {
			listeners.add(listener);

			return (): boolean => listeners.delete(listener);
		},
		emit: () => listeners.forEach((listener) => listener(event)),
	};
};

describe('defineReporter', () => {
	it('gives the reporter events until it is disposed', () => {
		const source = createSource();
		const received: RunEvent[] = [];
		const reporter = defineReporter(() => ({
			onEvent: (next): void => {
				received.push(next);
			},
		}))(source, undefined);

		source.emit();
		reporter.dispose();
		source.emit();

		expect(received).toEqual([event]);
	});

	it('unsubscribes before it lets the reporter release what it holds', () => {
		const source = createSource();
		const calls: string[] = [];
		const reporter = defineReporter(() => ({
			onEvent: (): void => {
				calls.push('event');
			},
			onDispose: (): void => {
				source.emit();
				calls.push('disposed');
			},
		}))(source, undefined);

		reporter.dispose();

		expect(calls).toEqual(['disposed']);
	});

	it('passes the options to the setup and adds the api to the reporter', () => {
		const reporter = defineReporter((name: string) => ({
			onEvent: (): void => {},
			api: { label: name },
		}))(createSource(), 'log');

		expect(reporter.label).toBe('log');
	});
});
