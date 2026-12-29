import { describe, expect, it } from 'vitest';

import { OutputFormatError } from '../../output/index.ts';
import { fixture } from '../../testing.ts';

import { dockerInspect } from './docker-inspect.ts';
import { dockerPs } from './docker-ps.ts';

const output = (stdout: string, exitCode = 0): { stdout: string; stderr: string; exitCode: number } => ({ stdout, stderr: '', exitCode });

describe('dockerInspect', () => {
	it('asks only for the name and the state', () => {
		expect(dockerInspect.build(['demo-api-1']).text)
			.toBe(`docker inspect --format '{"Name":{{json .Name}},"State":{{json .State}}}' -- demo-api-1`);
	});

	it('with and without a healthcheck', () => {
		expect(dockerInspect.parse(output(fixture('docker/inspect.healthy-and-plain')), [])).toEqual([
			{ name: 'demo-api-1', status: 'running', health: 'healthy' },
			{ name: 'demo-worker-1', status: 'running', health: 'none' },
		]);
	});

	it('running and exited', () => {
		const states = dockerInspect.parse(output(fixture('docker/inspect.running-and-exited')), []);

		expect(states).toHaveLength(16);
		expect(states.filter(({ status }) => status === 'exited')).toHaveLength(4);
	});

	it('a state of a newer Docker is `unknown`, a changed format an error', () => {
		expect(dockerInspect.parse(output('{"Name":"/a","State":{"Status":"frozen","Health":{"Status":"sleepy"}}}\n'), []))
			.toEqual([{ name: 'a', status: 'unknown', health: 'unknown' }]);
		expect(() => dockerInspect.parse(output('{"Name":"/a"}\n'), [])).toThrow(OutputFormatError);
	});

	it('a missing container: code 1 is an answer, the others are read', () => {
		expect(dockerInspect.exitCodes).toEqual([0, 1]);
		expect(dockerInspect.parse(output('', 1), [])).toEqual([]);
	});
});

describe('dockerPs', () => {
	it('JSON Lines', () => {
		expect(dockerPs.build().text).toBe(`docker ps --format '{{json .}}'`);
	});

	it('names and statuses', () => {
		expect(dockerPs.parse(output(fixture('docker/ps.running')))).toEqual([
			{ name: 'demo-worker-1', status: 'Up 3 seconds' },
			{ name: 'demo-api-1', status: 'Up 3 seconds (healthy)' },
		]);
		expect(dockerPs.parse(output(fixture('docker/ps.mixed-health')))).toHaveLength(12);
	});
});
