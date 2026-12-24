import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { TaskopError } from 'taskop-shell/errors';

import type { CoreThrownErrorDetails } from './shared/index.ts';

// Two copies of the core in one thread break in obscure ways: the context registry, `allHosts` and `instanceof RawShell`
// are per copy. The core doesn't try to survive that, it refuses at once. A worker has a `globalThis` of its own.

export interface CoreCopy {
	// `src` or `dist` of the package: they are different modules too
	readonly path: string;
	readonly version: string;
}

const CoreCopyKey = Symbol.for('taskop-core');

type DuplicateCoreDetails = CoreThrownErrorDetails['core.core-copy.duplicate'];

/** A second copy of the core in the thread: import it by the name of the package and keep one version in dependencies. */
export class DuplicateCoreError extends TaskopError<'core.core-copy.duplicate', DuplicateCoreDetails> {
	public constructor(first: CoreCopy, second: CoreCopy) {
		super('core.core-copy.duplicate', {
			firstPath: first.path,
			firstVersion: first.version,
			secondPath: second.path,
			secondVersion: second.version,
		});
	}
}

export const registerCoreCopy = (holder: Record<symbol, unknown>, copy: CoreCopy): void => {
	const registered = holder[CoreCopyKey] as CoreCopy | undefined;

	if (registered !== undefined && registered.path !== copy.path) {
		throw new DuplicateCoreError(registered, copy);
	}

	holder[CoreCopyKey] = registered ?? copy;
};

const readVersion = (packageRoot: string): string => (
	(JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf8')) as { version: string }).version
);

const moduleDirectory = path.dirname(fileURLToPath(import.meta.url));

registerCoreCopy(globalThis, { path: moduleDirectory, version: readVersion(path.dirname(moduleDirectory)) });
