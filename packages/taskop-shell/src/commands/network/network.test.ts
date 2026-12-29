import { execFile } from 'node:child_process';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { describe, expect, it } from 'vitest';

import { toScript } from '../../shell/index.ts';
import { fixture } from '../../testing.ts';

import { curlHttpStatus } from '../curl/index.ts';

import { tcpConnect } from './tcp-connect.ts';

const execFileAsync = promisify(execFile);

const output = (stdout: string, exitCode = 0): { stdout: string; stderr: string; exitCode: number } => ({ stdout, stderr: '', exitCode });

describe('tcpConnect', () => {
	it('bash /dev/tcp bounded by `timeout`, host and port as arguments of the inner bash', () => {
		expect(tcpConnect.build({ host: '10.0.0.2', port: 8080 }).text)
			.toBe(`timeout 3 bash -c 'exec 3<>"/dev/tcp/$1/$2"' bash 10.0.0.2 8080`);
	});

	it('a host is never code of the inner bash', async () => {
		const directory = await mkdtemp(path.join(tmpdir(), 'taskop-tcp-'));
		const marker = path.join(directory, 'pwned');
		const script = toScript(tcpConnect.build({ host: `$(touch ${marker})`, port: 80 }));

		try {
			// `timeout` is not on every machine running the tests: here it only runs the rest
			await execFileAsync('bash', ['-c', `timeout() { shift; "$@"; }; ${script}`]).catch(() => undefined);

			await expect(access(marker)).rejects.toThrow();
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	it('a refused or timed out connection is «no»', () => {
		expect(tcpConnect.parse(output(fixture('tcp/connect.refused'), 1), { host: '127.0.0.1', port: 8080 })).toBe(false);
		expect(tcpConnect.parse(output('', 124), { host: '127.0.0.1', port: 8080 })).toBe(false);
		expect(tcpConnect.parse(output(''), { host: '127.0.0.1', port: 8080 })).toBe(true);
	});
});

describe('curlHttpStatus', () => {
	it('the status, `null` while nothing answers', () => {
		expect(curlHttpStatus.build('http://10.0.0.2:8080/heartbeat').text)
			.toBe(`curl -s -o /dev/null -w '%{http_code}' --max-time 5 -- http://10.0.0.2:8080/heartbeat`);
		expect(curlHttpStatus.parse(output(fixture('curl/http-status.ok')), '')).toBe(200);
		expect(curlHttpStatus.parse(output(fixture('curl/http-status.no-listener'), 7), '')).toBeNull();
	});
});
