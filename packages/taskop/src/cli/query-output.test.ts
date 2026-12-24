import { describe, expect, it } from 'vitest';

import { createConsoleTheme } from '../format/index.ts';

import type { CliEnvironment } from './cli.types.ts';
import { withQueryOutput } from './query-output.ts';

const ClearLine = '\r\u001B[2K';
const PlainView = { theme: createConsoleTheme({ colors: false, slowThresholdMs: 10_000 }) };

const environmentOf = (isTTY: boolean): { environment: CliEnvironment; text: () => string } => {
	const chunks: string[] = [];
	const stdout = { isTTY, columns: 80, write: (chunk: string): boolean => chunks.push(chunk) > 0 };

	return {
		environment: { cwd: '.', stdout, stderr: stdout, interactive: isTTY },
		text: () => chunks.join(''),
	};
};

const writeTwoBlocks = async (environment: CliEnvironment): Promise<string> => withQueryOutput(
	environment,
	PlainView,
	'querying hosts',
	async ({ writeBlock }) => {
		writeBlock(['facts web1:', '  OS  debian 12']);
		writeBlock(['facts web2:']);

		return Promise.resolve('done');
	},
);

describe('withQueryOutput', () => {
	it('without a TTY: the blocks as they are, an empty line between them, no spinner', async () => {
		const { environment, text } = environmentOf(false);

		expect(await writeTwoBlocks(environment)).toBe('done');
		expect(text()).toBe('facts web1:\n  OS  debian 12\n\nfacts web2:\n');
	});

	it('with a TTY: the spinner while the query waits, the blocks above it, nothing of it left at the end', async () => {
		const { environment, text } = environmentOf(true);

		await writeTwoBlocks(environment);

		expect(text()).toContain('◒ querying hosts');
		expect(text()).toContain('facts web1:\n  OS  debian 12\n');
		expect(text().endsWith(ClearLine)).toBe(true);
	});

	it('the spinner is gone when the query fails', async () => {
		const { environment, text } = environmentOf(true);
		const failing = withQueryOutput(environment, PlainView, 'closing connections', async () => Promise.reject(new Error('boom')));

		await expect(failing).rejects.toThrow('boom');
		expect(text().endsWith(ClearLine)).toBe(true);
	});
});
