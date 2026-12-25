import type { ConfigLoader } from './config-loader.types.ts';
import { importUserCode } from './user-code.ts';

let registration: Promise<void> | undefined;

// Not `tsImport`: it loads the imports of the config in its own namespace, so the config would get a second
// copy of `taskop-core`, which fails on load (`core-copy.ts`). A global hook keeps one copy;
// it stays on for the whole process, since tasks may import `.ts` modules later. A failed registration is
// forgotten, so the next load tries again instead of failing the same way.
const registerTypeScript = async (): Promise<void> => {
	if (registration === undefined) {
		registration = import('tsx/esm/api')
			.then(({ register }) => {
				register();
			})
			.catch((error: unknown) => {
				registration = undefined;

				throw error;
			});
	}

	return registration;
};

// For what Node can't load: `.js` imports of `.ts` files, syntax that can't be erased.
// Registered on the first load — then the modules the tasks import later go through it too.
export const tsxLoader: ConfigLoader = {
	name: 'tsx',
	load: async (filePath) => {
		await registerTypeScript();

		return importUserCode(filePath);
	},
};
