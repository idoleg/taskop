import type { Group, HostSelectorItem } from './define.types.ts';

export interface GroupDefinition {
	name: string;
	hosts: readonly HostSelectorItem[];
}

export const defineGroup = (definition: GroupDefinition): Group => ({
	...definition,
	kind: 'group',
});
