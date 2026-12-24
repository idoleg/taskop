import { createFakeTransport } from 'taskop-core/testing';
import type { FakeTransport } from 'taskop-core/testing';
import { aptUpdateAge } from 'taskop-shell';
import { fixture, matches } from 'taskop-shell/testing';

export type UpdateAge = 'fresh' | 'missing-stamp' | 'two-hours';

// A host whose lists were last updated `age` ago: `update`, `upgrade` and `repository` all look at it.
export const updatedHost = (age: UpdateAge): FakeTransport =>
	createFakeTransport().on(matches(aptUpdateAge), { stdout: fixture(`apt/update-age.${age}`) });
