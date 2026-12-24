import { describe, expect, it } from 'vitest';

import { fixture } from '../../testing.ts';

import { systemctlFailed } from './systemctl-failed.ts';
import { systemctlShow } from './systemctl-show.ts';

const output = (stdout: string): { stdout: string; stderr: string; exitCode: number } => ({ stdout, stderr: '', exitCode: 0 });

describe('systemctlShow', () => {
	it('asks for the properties of every unit', () => {
		expect(systemctlShow.build(['docker', 'ssh']).text)
			.toBe('systemctl show -p Id,UnitFileState,ActiveState,SubState -- docker ssh');
	});

	it.each([
		['enabled-active', 'ssh', { id: 'ssh.service', unitFileState: 'enabled', activeState: 'active', subState: 'running' }],
		['disabled-inactive', 'cron', { id: 'cron.service', unitFileState: 'disabled', activeState: 'inactive', subState: 'dead' }],
		['masked', 'cron', { id: 'cron.service', unitFileState: 'masked', activeState: 'inactive', subState: 'dead' }],
		// `is-enabled` printed nothing here, and the state of `is-active` landed in the wrong field
		['missing', 'no-such-unit', { id: 'no-such-unit.service', unitFileState: 'none', activeState: 'inactive', subState: 'dead' }],
	])('a unit: %s', (name, unit, state) => {
		expect(systemctlShow.parse(output(fixture(`systemctl/show/${name}`)), [unit])).toEqual([{ name: unit, ...state }]);
	});

	it('several units in the order of the names, an unknown one too', () => {
		const states = systemctlShow.parse(output(fixture('systemctl/show/two-units-and-missing')), ['docker', 'ssh', 'no-such-unit']);

		expect(states.map(({ name, activeState, unitFileState }) => [name, activeState, unitFileState])).toEqual([
			['docker', 'active', 'enabled'],
			['ssh', 'active', 'enabled'],
			['no-such-unit', 'inactive', 'none'],
		]);
	});

	it('a state of a newer systemd is `unknown`', () => {
		expect(systemctlShow.parse(output('Id=a.service\nActiveState=hibernating\nUnitFileState=frozen\n'), ['a']))
			.toMatchObject([{ activeState: 'unknown', unitFileState: 'unknown' }]);
	});

	it('a block per unit, or the output is not understood', () => {
		expect(() => systemctlShow.parse(output(fixture('systemctl/show/enabled-active')), ['ssh', 'cron']))
			.toThrow(expect.objectContaining({ code: 'shell.output.unit-blocks', details: { blocks: 1, units: 2 } }));
	});
});

describe('systemctlFailed', () => {
	it('the names of the failed units', () => {
		expect(systemctlFailed.parse(output(fixture('systemctl/failed.one-failed')))).toEqual(['broken.service']);
		expect(systemctlFailed.parse(output(fixture('systemctl/failed.none')))).toEqual([]);
	});

	it('a description with spaces', () => {
		expect(systemctlFailed.parse(output('zabbix-agent.service loaded failed failed Zabbix Agent\nx.mount loaded failed failed X\n')))
			.toEqual(['zabbix-agent.service', 'x.mount']);
	});
});
