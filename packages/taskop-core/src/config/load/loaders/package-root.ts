import { existsSync } from 'node:fs';
import path from 'node:path';

export interface PackageRoots {
	readonly of: (filePath: string) => string;
}

/** Finds the directory of the nearest `package.json` above a file, cached by directory; the filesystem root when there is none. */
export const createPackageRoots = (): PackageRoots => {
	const roots = new Map<string, string>();

	const findRoot = (directory: string): string => {
		const cached = roots.get(directory);

		if (cached !== undefined) {
			return cached;
		}

		const parent = path.dirname(directory);
		let root = directory;

		if (!existsSync(path.join(directory, 'package.json')) && parent !== directory) {
			root = findRoot(parent);
		}

		roots.set(directory, root);

		return root;
	};

	return {
		of: (filePath) => findRoot(path.dirname(filePath)),
	};
};
