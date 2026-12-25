// npm shows the README.md of the packed package, and the CLI's own README is for contributors: the `taskop` package
// is packed with the repository's README instead (prepack `write`) and gets its own back afterwards (postpack `restore`).

import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

type Command = 'write' | 'restore';

type PackageManifest = {
	version: string;
};

const RepositoryUrl = 'https://github.com/idoleg/taskop';
// a `blob/` page shows a file, it isn't the file: images are served from raw.githubusercontent.com
const RawUrl = 'https://raw.githubusercontent.com/idoleg/taskop';
const RelativeImagePattern = /(!\[[^\]]*\])\((?!https?:\/\/)([^)\s]+)\)/g;
// a link target that is not a URL, an in-page anchor or a mail address: a path in the repository
const RelativeLinkPattern = /\]\((?!https?:\/\/|#|mailto:)([^)\s]+)\)/g;

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
const packageDirectory = process.cwd();
const readmePath = path.join(packageDirectory, 'README.md');
// a backup left by a pack that broke midway is kept: the README beside it is then the generated one
const backupPath = path.join(packageDirectory, 'node_modules', '.cache', 'package-readme', 'README.md');

/** The repository's README with its relative links and images pointing at the package's version tag on GitHub. */
const renderReadme = (): string => {
	const manifest = JSON.parse(readFileSync(path.join(packageDirectory, 'package.json'), 'utf8')) as PackageManifest;
	const tag = `taskop@${manifest.version}`;
	const readme = readFileSync(path.join(repositoryRoot, 'README.md'), 'utf8');

	return readme
		.replaceAll(RelativeImagePattern, (_match, alt: string, target: string) => `${alt}(${RawUrl}/${tag}/${target})`)
		.replaceAll(RelativeLinkPattern, (_match, target: string) => `](${RepositoryUrl}/blob/${tag}/${target})`);
};

const write = (): void => {
	if (!existsSync(backupPath)) {
		mkdirSync(path.dirname(backupPath), { recursive: true });
		copyFileSync(readmePath, backupPath);
	}

	writeFileSync(readmePath, renderReadme());
};

const restore = (): void => {
	if (!existsSync(backupPath)) {
		return;
	}

	copyFileSync(backupPath, readmePath);
	rmSync(backupPath);
};

const command = process.argv[2] as Command | undefined;

switch (command) {
	case 'write':
		write();
		break;
	case 'restore':
		restore();
		break;
	case undefined:
		throw new Error('usage: package-readme.ts write | restore');
}
