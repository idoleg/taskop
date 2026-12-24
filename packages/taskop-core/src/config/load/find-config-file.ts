import { existsSync } from 'node:fs';
import path from 'node:path';

export const ConfigFileName = 'taskop.config.ts';

// The current directory and its parents, up to the one with `.git` (the root of the repository).
export const findConfigFile = (cwd: string): string | undefined => {
	const candidate = path.join(cwd, ConfigFileName);

	if (existsSync(candidate)) {
		return candidate;
	}

	const parent = path.dirname(cwd);

	return existsSync(path.join(cwd, '.git')) || parent === cwd ? undefined : findConfigFile(parent);
};
