import { createFakeTransport } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { systemctlShow } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';

export type UnitState = 'disabled-inactive' | 'enabled-active' | 'masked' | 'missing';

// A host whose unit is in `state`: `status` and `service` both read it.
export const unitHost = (state: UnitState): FakeTransport =>
	createFakeTransport().on(matches(systemctlShow), { stdout: fixture(`systemctl/show/${state}`) });
