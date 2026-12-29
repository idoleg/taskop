import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { rawShell, toScript } from 'taskop-shell';
import type { CommandValue } from 'taskop-shell';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { CommandStream } from '../../run-model/index.ts';

import { createLocalTransport } from './local-transport.ts';
import type { ProcessRunner } from './process/index.ts';
import { createTransportCommand, toStrictScript } from './transport-command.ts';
import type { TransportCommand } from './transport-command.ts';
import type { Transport } from './transport.types.ts';

const command = (strings: TemplateStringsArray, ...values: readonly CommandValue[]): TransportCommand => (
	createTransportCommand(rawShell(strings, ...values))
);

describe('createLocalTransport', () => {
	const transport = createLocalTransport();
	let directory: string;

	beforeEach(async () => {
		directory = await mkdtemp(path.join(os.tmpdir(), 'taskop-local-transport-'));
	});

	afterEach(async () => {
		await rm(directory, { recursive: true, force: true });
	});

	describe('exec', () => {
		it('returns output and a non-zero exit code without throwing', async () => {
			const result = await transport.exec(command`echo out; echo err >&2; exit 3`);

			expect(result).toEqual({ exitCode: 3, stdout: 'out\n', stderr: 'err\n' });
		});

		it('runs a script from stdin in the same strict mode', async () => {
			const script = createTransportCommand(rawShell`VALUE=${`it's`}; export VALUE; printf %s "$VALUE"; false | true; echo reached`, {
				viaStdin: true,
			});
			const result = await transport.exec(script);

			expect(result).toMatchObject({ stdout: `it's` });
			expect(result.exitCode).not.toBe(0);
		});

		it('runs in strict mode: a failed pipeline fails the command', async () => {
			const result = await transport.exec(command`false | true; echo reached`);

			expect(result.exitCode).not.toBe(0);
			expect(result.stdout).toBe('');
		});

		it('streams output line by line, separately for stdout and stderr', async () => {
			const lines: [CommandStream, string][] = [];

			await transport.exec(command`printf 'one\\ntwo\\n'; printf 'warning' >&2; printf 'no newline'`, {
				onLine: (stream, line) => lines.push([stream, line]),
			});

			expect(lines.filter(([stream]) => stream === 'stdout').map(([, line]) => line)).toEqual(['one', 'two', 'no newline']);
			expect(lines.filter(([stream]) => stream === 'stderr')).toEqual([['stderr', 'warning']]);
		});

		it('keeps multi-byte characters intact', async () => {
			const lines: string[] = [];
			const text = 'café 日本語 🚀 '.repeat(5000);

			await transport.exec(command`printf '%s\\n' ${text}`, { onLine: (_, line) => lines.push(line) });

			expect(lines).toEqual([text]);
		});

		it('passes input through stdin', async () => {
			const result = await transport.exec(command`cat`, { input: 'secret value\n' });

			expect(result.stdout).toBe('secret value\n');
		});

		it('closes stdin when there is no input', async () => {
			const result = await transport.exec(command`cat`, { timeoutMs: 5000 });

			expect(result).toMatchObject({ exitCode: 0, stdout: '' });
		});

		it('stops the process on abort', async () => {
			const controller = new AbortController();
			const started = Date.now();
			const execution = transport.exec(command`sleep 10`, { signal: controller.signal });

			setTimeout(() => controller.abort(), 100);

			await expect(execution).resolves.toMatchObject({ exitCode: null, stopReason: 'aborted' });
			expect(Date.now() - started).toBeLessThan(5000);
		});

		it('does not start when the signal is already aborted', async () => {
			const result = await transport.exec(command`touch ${path.join(directory, 'started')}`, { signal: AbortSignal.abort() });

			expect(result).toMatchObject({ exitCode: null, stopReason: 'aborted' });
			await expect(stat(path.join(directory, 'started'))).rejects.toThrow();
		});

		it('stops the process on timeout', async () => {
			await expect(transport.exec(command`sleep 10`, { timeoutMs: 100 }))
				.resolves.toMatchObject({ exitCode: null, stopReason: 'timeout' });
		});
	});

	describe('download', () => {
		it('writes stdout bytes unchanged, hashes while streaming and forwards stderr only', async () => {
			const localPath = path.join(directory, 'nested', 'archive.tar.gz');
			const content = Buffer.from([0, 10, 13, 128, 255]);
			const lines: [CommandStream, string][] = [];

			await mkdir(path.dirname(localPath), { recursive: true });

			const result = await transport.download(
				command`printf '\\000\\012\\015\\200\\377'; printf 'warning\\n' >&2`,
				localPath,
				{ onLine: (stream, line) => lines.push([stream, line]) },
			);

			expect(await readFile(localPath)).toEqual(content);
			expect((await stat(localPath)).mode & 0o777).toBe(0o600);
			expect(result).toMatchObject({
				bytes: content.length,
				sha256: createHash('sha256').update(content).digest('hex'),
				exitCode: 0,
			});
			expect(lines).toEqual([['stderr', 'warning']]);
		});
	});

	describe('what runs', () => {
		const recordingTransport = (): { readonly calls: (readonly string[])[]; readonly transport: Transport } => {
			const calls: (readonly string[])[] = [];
			const runProcess: ProcessRunner = async (program, args, options) => {
				const input = options?.input === undefined ? [] : [`stdin: ${options.input.toString()}`];

				calls.push([program, ...args, ...input]);

				return Promise.resolve({ exitCode: 0, stdout: '', stderr: '' });
			};

			return { calls, transport: createLocalTransport({ runProcess }) };
		};

		it('runs the script of a command with values, never its text', async () => {
			const { calls, transport: recording } = recordingTransport();
			const shell = rawShell`cat ${'/srv/my app/notes'} ${`it's`}`;

			await recording.exec(createTransportCommand(shell));
			await recording.exec(createTransportCommand(shell, { viaStdin: true }));
			await recording.download(createTransportCommand(shell), path.join(directory, 'notes'));

			expect(calls).toEqual([
				['bash', '-c', toStrictScript(toScript(shell))],
				['bash', '-s', `stdin: ${toStrictScript(toScript(shell))}`],
				['bash', '-c', toStrictScript(toScript(shell))],
			]);
			expect(toScript(shell)).not.toBe(shell.text);
		});

		it('passes hostile values to bash as data', async () => {
			const values = ['$(touch pwned)', `'; touch pwned; '`, '"; touch pwned; "', 'a\nb'];
			const result = await transport.exec(command`printf '%s\\0' ${values} "${values}"`);

			// an array inside double quotes is one word, as "$@" would not be: its items joined by spaces
			expect(result.stdout.split('\0').slice(0, -1)).toEqual([...values, values.join(' ')]);
			await expect(stat(path.join(process.cwd(), 'pwned'))).rejects.toThrow();
		});
	});

	describe('sync', () => {
		it('copies the contents of a directory and reports changes', async () => {
			const source = path.join(directory, 'source');
			const target = path.join(directory, 'target');

			await transport.exec(command`mkdir -p ${source} ${target} && printf 'dump' > ${path.join(source, 'dump.sql')}`);

			const firstSync = await transport.sync(source, target);
			const secondSync = await transport.sync(source, target);

			expect(await readFile(path.join(target, 'dump.sql'), 'utf8')).toBe('dump');
			expect(firstSync.changes.some((change) => change.includes('dump.sql'))).toBe(true);
			expect(secondSync.changes.filter((change) => change.includes('dump.sql'))).toEqual([]);
		});
	});
});
