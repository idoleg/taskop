import { defineGroup } from '../define/index.ts';
import type { Group } from '../define/index.ts';

export const AllHostsName = 'all';

/** Every host of `defineConfig({ hosts })`, resolved when the config is validated; never `localHost`. */
export const allHosts: Group = defineGroup({ name: AllHostsName, hosts: [] });
