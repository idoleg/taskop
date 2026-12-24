import type { HostVarsContext } from '../../context/index.ts';

import type { Host, HostConnection, VarsDefinition } from './define.types.ts';

export interface HostDefinition {
	name: string;
	// next to the name in `taskop list`
	description?: string;
	connection: HostConnection;
	bootstrapConnection?: Partial<HostConnection>;
	// functions get `ctx: HostVarsContext` — the config vars and the resolved connection; tasks take what they declare
	vars?: VarsDefinition<HostVarsContext>;
}

export const defineHost = (definition: HostDefinition): Host => ({
	...definition,
	kind: 'host',
	vars: definition.vars ?? {},
});
