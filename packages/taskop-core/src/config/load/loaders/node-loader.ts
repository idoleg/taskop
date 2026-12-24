import type { ConfigLoader } from './config-loader.types.ts';
import { importUserCode } from './user-code.ts';

// Node strips the types itself, but only when the imports name the `.ts` file and the syntax is erasable.
export const nodeLoader: ConfigLoader = {
	name: 'node',
	load: importUserCode,
};
