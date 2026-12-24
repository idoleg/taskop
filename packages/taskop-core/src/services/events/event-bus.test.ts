import { describe, expect, it } from 'vitest';

import { CoreError, serializeError } from '../../shared/index.ts';

import type { RunEvent } from '../../run-model/index.ts';
import { createFakeClock, FakeClockTimestamp } from '../clock/clock.fake.ts';
import { createSecretMasker } from '../secret-masker.ts';

import { createEventBus } from './event-bus.ts';
import type { EventBus } from './event-bus.ts';

const createTestBus = (secrets: readonly string[] = []): EventBus<RunEvent> => {
	const masker = createSecretMasker();

	secrets.forEach((secret) => masker.register(secret));

	return createEventBus<RunEvent>({ runId: 'run-1', clock: createFakeClock(), masker });
};

const collect = (bus: EventBus<RunEvent>): RunEvent[] => {
	const events: RunEvent[] = [];

	bus.subscribe((event) => events.push(event));

	return events;
};

describe('createEventBus', () => {
	it('without the type argument carries only log events', () => {
		const bus = createEventBus({ runId: 'run-1', clock: createFakeClock(), masker: createSecretMasker() });
		const events: unknown[] = [];

		bus.subscribe((event) => events.push(event));
		bus.emit({ type: 'log', level: 'info', message: 'hello' });
		// @ts-expect-error an untyped bus does not accept an arbitrary event
		bus.emit({ type: 'anything' });

		expect(events).toHaveLength(2);
	});

	it('masks secrets in the params of a coded text and in the details of a serialized error', () => {
		const bus = createTestBus(['very-secret-value']);
		const events = collect(bus);
		const error = serializeError(new CoreError('core.sync.failed', {
			localDirectory: './dumps',
			destination: 'web1:/root',
			stderr: 'denied for very-secret-value',
			exitCode: 23,
		}));

		bus.emit({ type: 'log', level: 'warn', message: { code: 'core.log.error-ignored', params: { error: 'very-secret-value' } } });
		bus.emit({ type: 'host.failed', hostName: 'web1', durationMs: 0, error });

		expect(JSON.stringify(events)).not.toContain('very-secret-value');
		expect(events[0]).toMatchObject({ message: { code: 'core.log.error-ignored', params: { error: '***' } } });
		expect(events[1]).toMatchObject({ error: { code: 'core.sync.failed', details: { stderr: 'denied for ***' } } });
	});

	it('adds runId and timestamp', () => {
		const bus = createTestBus();
		const events = collect(bus);

		bus.emit({ type: 'log', level: 'info', message: 'hello' });

		expect(events).toEqual([{ type: 'log', level: 'info', message: 'hello', runId: 'run-1', timestamp: FakeClockTimestamp }]);
	});

	it('masks secrets before any listener sees the event', () => {
		const bus = createTestBus(['10.0.0.1', 'deploy-token']);
		const events = collect(bus);

		bus.emit({ type: 'host.connecting', hostName: 'web1', connection: { host: '10.0.0.1', port: 22 } });
		bus.emit({ type: 'command.output', commandId: 1, hostName: 'web1', stream: 'stdout', line: 'token: deploy-token', quiet: false });
		bus.emit({
			type: 'host.failed',
			hostName: 'web1',
			error: { name: 'Error', message: 'ssh: connect to host 10.0.0.1 port 22: timeout' },
			durationMs: 10,
		});

		expect(events).toMatchObject([
			{ connection: { host: '***', port: 22 } },
			{ line: 'token: ***' },
			{ error: { message: 'ssh: connect to host *** port 22: timeout' } },
		]);
	});

	it('stops delivering after unsubscribe', () => {
		const bus = createTestBus();
		const events: RunEvent[] = [];
		const unsubscribe = bus.subscribe((event) => events.push(event));

		bus.emit({ type: 'log', level: 'info', message: 'first' });
		unsubscribe();
		bus.emit({ type: 'log', level: 'info', message: 'second' });

		expect(events).toHaveLength(1);
	});

	it('reports a failing listener as a warning after the event reached everyone', () => {
		const bus = createTestBus(['secret-value']);

		bus.subscribe((event) => {
			if (event.type === 'task.started') {
				throw new Error('cannot render secret-value');
			}
		});

		const events = collect(bus);

		bus.emit({ type: 'task.started', hostName: 'web1', taskId: 'base:packages' });

		expect(events.map((event) => event.type)).toEqual(['task.started', 'log']);
		expect(events[1]).toMatchObject({
			type: 'log',
			level: 'warn',
			message: { code: 'core.log.listener-failed', params: { eventType: 'task.started', error: 'cannot render ***' } },
		});
	});

	it('does not loop when a listener fails on every event', () => {
		const bus = createTestBus();
		const events = collect(bus);

		bus.subscribe(() => {
			throw new Error('broken');
		});
		bus.emit({ type: 'log', level: 'info', message: 'hello' });

		expect(events.map((event) => event.type)).toEqual(['log', 'log']);
	});
});
