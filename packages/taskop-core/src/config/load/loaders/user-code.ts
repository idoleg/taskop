import { realpathSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';

import type { LoadedUserCode } from './config-loader.types.ts';
import { createUserCodeHook } from './user-code-hook.ts';

// one per process: the hook is global, like the module cache of Node
const hook = createUserCodeHook();
let hookRegistered = false;

const registerUserCodeHook = (): void => {
	if (!hookRegistered) {
		registerHooks({ resolve: hook.resolve });
		hookRegistered = true;
	}
};

// Imports the config by its real path: Node resolves symlinks in the imports, so the hook compares real paths.
// The config is loaded once per process: a second import gets the module, or the error, from Node's cache, so a reload
// or a retry after a fix is a new worker.
export const importUserCode = async (filePath: string): Promise<LoadedUserCode> => {
	registerUserCodeHook();

	const configPath = realpathSync(filePath);
	const files = hook.start(configPath);
	const module = await import(pathToFileURL(configPath).href) as { default?: unknown };

	return { value: module.default, files };
};
