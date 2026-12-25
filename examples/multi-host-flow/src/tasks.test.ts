import { answerFacts, createFakeTransport, runTestCheck, runTestTask } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { fileWrite, systemctl } from 'taskop-shell';
import { matches } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { diskSpaceCheck, systemCheck } from './checks.ts';
import { releaseEnv } from './release-env.ts';
import { dbServer, webServer } from './servers.fake.ts';
import { healthTask, migrateTask, releaseTask } from './tasks.ts';

const vars = { appVersion: '2.3.0', appPort: 8080, dbHost: '203.0.113.12' };
const CurrentRelease = releaseEnv(vars);

const ran = (transport: FakeTransport, matcher: (script: string) => boolean): boolean =>
	transport.scripts().some((script) => matcher(script));

describe('preflight', () => {
	it('disk-space passes with enough free space', async () => {
		const check = runTestCheck(diskSpaceCheck, { transport: dbServer('2.3.0', 30), vars: { minFreePercent: 25 } });

		await expect(check).resolves.toBeDefined();
	});

	it('disk-space fails below the limit of the host', async () => {
		await expect(runTestCheck(diskSpaceCheck, { transport: dbServer('2.3.0', 20), vars: { minFreePercent: 25 } }))
			.rejects.toThrow('20% of /srv is free, the plan needs 25%');
	});

	it('system accepts Debian and refuses anything else', async () => {
		const alpine = answerFacts(createFakeTransport(), { osRelease: { stdout: 'ID=alpine\nVERSION_ID=3.22.2\n' } });

		await expect(runTestCheck(systemCheck, { transport: dbServer('2.3.0') })).resolves.toBeDefined();
		await expect(runTestCheck(systemCheck, { transport: alpine })).rejects.toThrow('runs alpine 3.22.2');
	});
});

describe('db:migrate', () => {
	it('leaves a schema that is already at the version', async () => {
		const transport = dbServer('2.3.0');

		await runTestTask(migrateTask, { transport, vars });

		expect(ran(transport, (script) => script.includes('bin/migrate'))).toBe(false);
	});

	it('migrates an older schema, the version as one argument', async () => {
		const transport = dbServer('2.2.4');

		await runTestTask(migrateTask, { transport, vars });

		expect(transport.scripts()).toContain('/srv/app/bin/migrate --to 2.3.0');
	});
});

describe('web:release', () => {
	it('writes a new release and restarts the app', async () => {
		const transport = webServer({ release: releaseEnv({ ...vars, appVersion: '2.2.4' }) });

		await runTestTask(releaseTask, { transport, vars });

		const written = transport.calls.flatMap((call) => (call.kind === 'exec' && matches(fileWrite)(call.script) ? [call.input] : []));

		expect(written).toEqual([CurrentRelease]);
		expect(ran(transport, matches(systemctl))).toBe(true);
	});

	it('leaves the same release running', async () => {
		const transport = webServer({ release: CurrentRelease });

		await runTestTask(releaseTask, { transport, vars });

		expect(ran(transport, matches(systemctl))).toBe(false);
	});
});

describe('web:health', () => {
	it('asks the app on the port of the host', async () => {
		const transport = webServer({ release: CurrentRelease });

		await runTestTask(healthTask, { transport, vars: { appPort: 8081 } });

		expect(ran(transport, (script) => script.includes('http://127.0.0.1:8081/health'))).toBe(true);
	});
});
