import { EventEmitter } from 'node:events';

import { describe, expect, it, vi } from 'vitest';

import { listenForInterrupts } from './signals.ts';

describe('listenForInterrupts', () => {
	interface Setup {
		readonly target: EventEmitter;
		readonly abort: () => void;
		readonly exit: (code: number) => void;
		readonly write: (text: string) => void;
		readonly stop: () => void;
	}

	const setup = (): Setup => {
		const target = new EventEmitter();
		const abort = vi.fn();
		const exit = vi.fn();
		const write = vi.fn();
		const stop = listenForInterrupts({ abort, exit, write, target });

		return { target, abort, exit, write, stop };
	};

	it('the first Ctrl+C aborts the run and explains what happens', () => {
		const { target, abort, exit, write } = setup();

		target.emit('SIGINT');

		expect(abort).toHaveBeenCalledTimes(1);
		expect(exit).not.toHaveBeenCalled();
		expect(write).toHaveBeenCalledWith(expect.stringContaining('Ctrl+C again — exit at once'));
	});

	it('the second one exits at once with 130', () => {
		const { target, abort, exit } = setup();

		target.emit('SIGINT');
		target.emit('SIGTERM');

		expect(abort).toHaveBeenCalledTimes(1);
		expect(exit).toHaveBeenCalledWith(130);
	});

	it('stops listening when disposed', () => {
		const { target, abort, stop } = setup();

		stop();
		target.emit('SIGINT');

		expect(abort).not.toHaveBeenCalled();
		expect(target.listenerCount('SIGINT')).toBe(0);
	});
});
