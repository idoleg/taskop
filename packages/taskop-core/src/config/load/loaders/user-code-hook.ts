import type { ResolveFnOutput, ResolveHookSync } from 'node:module';
import { fileURLToPath } from 'node:url';

import { ConfigLoadError } from '../config-load-error.ts';

import { createPackageRoots } from './package-root.ts';

export interface UserCodeHook {
	// `configPath` is a real path: Node resolves symlinks, so the hook sees real paths. The returned set is filled
	// by `resolve` while the config loads and later, with the modules the tasks import
	readonly start: (configPath: string) => ReadonlySet<string>;
	readonly resolve: ResolveHookSync;
}

// the user code: files whose nearest package.json is the config's one
interface UserCodePackage {
	readonly root: string;
	readonly files: Set<string>;
}

const isPathSpecifier = (specifier: string): boolean => /^(?:\.{1,2}\/|\/|file:)/.test(specifier);

// by path it is a second instance of the module, whose classes the core doesn't recognize
const assertImportedByName = (specifier: string, parentPath: string, filePath: string): void => {
	if (isPathSpecifier(specifier)) {
		throw new ConfigLoadError('core.config.import-by-path', { parentPath, specifier, filePath });
	}
};

/**
 * Resolve hook over the user code: collects the files of the config's package and forbids importing a file of another
 * package by path. URLs pass through unchanged; an import is user code when its parent lies in the config's package.
 */
export const createUserCodeHook = (): UserCodeHook => {
	const packageRoots = createPackageRoots();
	const packages = new Map<string, UserCodePackage>();

	return {
		start: (configPath): ReadonlySet<string> => {
			const root = packageRoots.of(configPath);
			let userPackage = packages.get(root);

			if (userPackage === undefined) {
				userPackage = { root, files: new Set() };
				packages.set(root, userPackage);
			}

			userPackage.files.add(configPath);

			return userPackage.files;
		},
		resolve: (specifier, context, nextResolve): ResolveFnOutput => {
			const resolved = nextResolve(specifier, context);
			const { parentURL } = context;

			if (packages.size === 0 || parentURL === undefined || !parentURL.startsWith('file:') || !resolved.url.startsWith('file:')) {
				return resolved;
			}

			const parentPath = fileURLToPath(parentURL);
			const userPackage = packages.get(packageRoots.of(parentPath));

			if (userPackage === undefined) {
				return resolved;
			}

			const filePath = fileURLToPath(resolved.url);

			if (packageRoots.of(filePath) !== userPackage.root) {
				assertImportedByName(specifier, parentPath, filePath);

				return resolved;
			}

			userPackage.files.add(filePath);

			return resolved;
		},
	};
};
