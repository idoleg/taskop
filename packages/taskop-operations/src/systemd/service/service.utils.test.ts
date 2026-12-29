import { systemctl } from 'taskop-shell';
import type { UnitFileState } from 'taskop-shell';
import { describe, expect, it } from 'vitest';

import type { DesiredServiceState } from './service.types.ts';
import { serviceActions } from './service.utils.ts';

// the commands the actions become, one per action
const texts = (actions: ReturnType<typeof serviceActions>): string[] => (
	actions.length === 0 ? [] : systemctl.build(actions).text.split(' && ')
);

describe('serviceActions', () => {
	it('only the actions needed', () => {
		const plan = (status: { enabled: boolean; active: boolean }, desired: DesiredServiceState): string[] => (
			texts(serviceActions('fail2ban', { unitFileState: status.enabled ? 'enabled' : 'disabled', ...status }, desired))
		);

		expect(plan({ enabled: false, active: false }, { enabled: true, state: 'started' }))
			.toEqual(['systemctl enable -- fail2ban', 'systemctl start -- fail2ban']);
		expect(plan({ enabled: true, active: true }, { enabled: false, state: 'stopped' }))
			.toEqual(['systemctl disable -- fail2ban', 'systemctl stop -- fail2ban']);
		expect(plan({ enabled: true, active: true }, { enabled: true, state: 'started' })).toEqual([]);
		expect(plan({ enabled: false, active: true }, {})).toEqual([]);
	});

	it('masks: with --now only a running unit, a masked one only gets stopped; unmask goes first', () => {
		const plan = (unitFileState: UnitFileState, active: boolean, desired: DesiredServiceState): string[] => (
			texts(serviceActions('bluetooth', { unitFileState, active, enabled: unitFileState === 'enabled' }, desired))
		);

		expect(plan('enabled', true, { masked: true, enabled: true })).toEqual(['systemctl mask --now -- bluetooth']);
		expect(plan('none', false, { masked: true })).toEqual(['systemctl mask -- bluetooth']);
		expect(plan('masked', false, { masked: true })).toEqual([]);
		expect(plan('masked', true, { masked: true })).toEqual(['systemctl stop -- bluetooth']);
		expect(plan('masked', false, { masked: false, enabled: true, state: 'started' }))
			.toEqual(['systemctl unmask -- bluetooth', 'systemctl enable -- bluetooth', 'systemctl start -- bluetooth']);
	});
});
