// Tests in the workspace resolve the packages by their sources and links, so only tarballs installed elsewhere show
// what users get: a `files` or `exports` mistake, an unreplaced `workspace:` range, a second copy of taskop-shell.

import { spawnSync } from 'node:child_process';
import {
	copyFileSync,
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

type ManagerName = 'npm' | 'pnpm' | 'yarn' | 'yarn-pnp';

type PackageName = 'taskop' | 'taskop-core' | 'taskop-operations' | 'taskop-shell';

type Tarball = {
	name: PackageName;
	version: string;
	filePath: string;
};

type Manifest = {
	name: string;
	version: string;
	dependencies?: Record<string, string>;
	peerDependencies?: Record<string, string>;
	optionalDependencies?: Record<string, string>;
};

// what entries.mjs prints
type EntriesResult = {
	functions: boolean;
	rendered: boolean;
	shellCopies: number;
	notBlocked: string[];
};

type Project = {
	manager: ManagerName;
	directory: string;
};

const AllManagers: ManagerName[] = ['npm', 'pnpm', 'yarn', 'yarn-pnp'];
// in the order of their dependencies: shell < core < operations, the CLI on top
const PackageNames: PackageName[] = ['taskop-shell', 'taskop-core', 'taskop-operations', 'taskop'];
const YarnVersion = '4.19.0';
const ProtocolPattern = /^(?:workspace|catalog):/;
const ShellPackage = 'taskop-shell';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
const exampleDirectory = path.join(repositoryRoot, 'examples/basic');

const usage = `Usage: node scripts/smoke-packages.ts [options]

  --managers <list>  package managers to install with, comma-separated: ${AllManagers.join(', ')} (default: npm)
  --all              every package manager above
  --out <dir>        where to put the tarballs, a new or empty directory (default: a temporary one)
  --list-files       print the files of each tarball
  --no-build         don't run \`pnpm build\` first
  --keep             keep the temporary projects
`;

//// Processes

// The variables pnpm passes to the scripts it runs would configure the npm, pnpm and yarn of the projects too; the
// OIDC request variables of a CI job are dropped so the installed code can never ask for a publish token.
const cleanEnvironment = (): NodeJS.ProcessEnv => Object.fromEntries(
	Object.entries(process.env).filter(([key]) => !/^(?:npm_|pnpm_|berry_|yarn_|ACTIONS_ID_TOKEN_REQUEST_)/i.test(key)),
);

const environment = cleanEnvironment();

const run = (command: string, args: string[], cwd: string): string => {
	const result = spawnSync(command, args, { cwd, env: environment, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

	if (result.error !== undefined || result.status !== 0) {
		const output = [result.stdout, result.stderr].filter(Boolean).join('\n');
		const reason = result.error?.message ?? `exit ${String(result.status)}`;

		throw new Error(`\`${[command, ...args].join(' ')}\` failed in ${cwd} (${reason})\n${output}`);
	}

	return result.stdout;
};

const step = (text: string): void => {
	console.log(`\n▶ ${text}`);
};

const fail = (text: string): never => {
	throw new Error(text);
};

//// Tarballs

const readManifest = (directory: string): Manifest => JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8')) as Manifest;

const packAll = (tarballDirectory: string): Tarball[] => PackageNames.map((name) => {
	const packageDirectory = path.join(repositoryRoot, 'packages', name);
	const { version } = readManifest(packageDirectory);

	// pnpm pack, as changesets packs for the release: it replaces `workspace:` and `catalog:` specifiers
	run('pnpm', ['pack', '--pack-destination', tarballDirectory], packageDirectory);

	return { name, version, filePath: path.join(tarballDirectory, `${name}-${version}.tgz`) };
});

const tarballFiles = (tarball: Tarball): string[] => run('tar', ['-tzf', tarball.filePath], repositoryRoot)
	.split('\n')
	.filter(Boolean)
	.map((entry) => entry.replace(/^package\//, ''))
	.sort();

const tarballManifest = (tarball: Tarball): Manifest => (
	JSON.parse(run('tar', ['-xzOf', tarball.filePath, 'package/package.json'], repositoryRoot)) as Manifest
);

const checkManifest = (tarball: Tarball): void => {
	const manifest = tarballManifest(tarball);
	const specifiers = [manifest.dependencies, manifest.peerDependencies, manifest.optionalDependencies]
		.flatMap((dependencies) => Object.entries(dependencies ?? {}));
	const unresolved = specifiers.filter(([, specifier]) => ProtocolPattern.test(specifier));

	if (unresolved.length > 0) {
		fail(`${tarball.name}: the packed package.json keeps ${unresolved.map(([name, specifier]) => `${name}@${specifier}`).join(', ')}`);
	}

	const internal = specifiers
		.filter(([name]) => PackageNames.includes(name as PackageName))
		.map(([name, specifier]) => `${name} ${specifier}`);

	console.log(`  ${tarball.name}@${manifest.version}: ${internal.join(', ') || 'no internal dependencies'}`);
};

// the CLI is packed with the repository's README (scripts/package-readme.ts), its links made absolute for npm
const checkCliReadme = (tarball: Tarball): void => {
	const packed = run('tar', ['-xzOf', tarball.filePath, 'package/README.md'], repositoryRoot);
	const firstSection = readFileSync(path.join(repositoryRoot, 'README.md'), 'utf8').match(/^## .+$/m)?.[0];
	const relativeLinks = packed.match(/\]\((?!https?:\/\/|#|mailto:)[^)\s]+\)/g) ?? [];

	if (firstSection === undefined || !packed.includes(firstSection) || relativeLinks.length > 0) {
		fail(`${tarball.name}: README.md is not the repository's README with absolute links (relative: ${JSON.stringify(relativeLinks)})`);
	}

	if (readFileSync(path.join(repositoryRoot, 'packages', 'taskop', 'README.md'), 'utf8') === packed) {
		fail(`${tarball.name}: postpack did not put the CLI's own README back`);
	}
};

const checkFiles = (tarball: Tarball, listFiles: boolean): void => {
	const files = tarballFiles(tarball);
	const testFiles = files.filter((file) => /\.test\.|\.test-utils\.|__snapshots__|(?:^|\/)reference\//.test(file));
	const required = ['package.json', 'README.md', 'CHANGELOG.md', 'LICENSE'];
	const missing = required.filter((file) => !files.includes(file));

	if (testFiles.length > 0 || missing.length > 0) {
		fail(`${tarball.name}: test files ${JSON.stringify(testFiles)}, missing ${JSON.stringify(missing)}`);
	}

	if (tarball.name === 'taskop') {
		checkCliReadme(tarball);
	}

	console.log(`  ${tarball.name}: ${String(files.length)} files`);

	if (listFiles) {
		files.forEach((file) => {
			console.log(`    ${file}`);
		});
	}
};

const lintTarball = (tarball: Tarball): void => {
	run('pnpm', ['exec', 'publint', 'run', tarball.filePath, '--strict'], repositoryRoot);
	// ESM only for Node >=22.18: `esm-only` skips the CommonJS and node10 resolutions the packages don't offer
	run('pnpm', ['exec', 'attw', tarball.filePath, '--profile', 'esm-only', '--format', 'table-flipped'], repositoryRoot);
	console.log(`  ${tarball.name}: publint and attw passed`);
};

//// Projects

const dependencySpecifiers = (tarballs: Tarball[]): Record<string, string> => Object.fromEntries(
	tarballs.map((tarball) => [tarball.name, `file:./tarballs/${path.basename(tarball.filePath)}`]),
);

// A dependency of a tarball names its siblings by range (`taskop-shell ^0.2.0`), which the registry would resolve;
// the overrides send every one of them to the tarball.
const projectManifest = (manager: ManagerName, tarballs: Tarball[]): object => {
	const dependencies = dependencySpecifiers(tarballs);
	const npmOverrides = Object.fromEntries(tarballs.map((tarball) => [tarball.name, `$${tarball.name}`]));

	return {
		name: `taskop-smoke-${manager}`,
		version: '0.0.0',
		private: true,
		type: 'module',
		dependencies,
		overrides: manager === 'npm' ? npmOverrides : undefined,
		pnpm: manager === 'pnpm' ? { overrides: dependencies } : undefined,
		resolutions: manager === 'yarn' || manager === 'yarn-pnp' ? dependencies : undefined,
	};
};

const managerFiles = (manager: ManagerName): Record<string, string> => {
	switch (manager) {
		case 'npm':
			return {};
		case 'pnpm':
			// a peer dependency the project doesn't list is an error, not a silent second install
			return { '.npmrc': 'strict-peer-dependencies=true\nauto-install-peers=false\n' };
		case 'yarn':
		case 'yarn-pnp':
			return {
				'.yarnrc.yml': [
					`nodeLinker: ${manager === 'yarn' ? 'node-modules' : 'pnp'}`,
					// a fresh project has no lockfile, and CI=true would make the install immutable
					'enableImmutableInstalls: false',
					'enableTelemetry: false',
					'',
				].join('\n'),
				'yarn.lock': '',
			};
	}
};

// imports the packages and the CLI entries by name, as a consumer does
const EntriesScript = `import { createRequire } from 'node:module';
import { realpathSync } from 'node:fs';
import { createConsoleReporter, defineReporter } from 'taskop/reporters';
import { renderError, renderText } from 'taskop/messages';
import { defineTask } from 'taskop-core';
import { file } from 'taskop-operations';

const require = createRequire(import.meta.url);
const shellFrom = (from) => realpathSync(createRequire(require.resolve(from)).resolve('taskop-shell/package.json'));
const shellCopies = new Set(['taskop', 'taskop-core', 'taskop-operations', '.']
	.map((from) => shellFrom(\`\${from}/package.json\`)));
const blocked = await Promise.all(['taskop', 'taskop/dist/cli/main.js', 'taskop-core/dist/index.js'].map((specifier) =>
	import(specifier).then(() => specifier, (error) => (error.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED' ? undefined : specifier))));

console.log(JSON.stringify({
	functions: [createConsoleReporter, defineReporter, renderError, renderText, defineTask, file]
		.every((value) => typeof value === 'function'),
	rendered: renderText({ code: 'cli.disconnect.none', params: {} }) !== 'cli.disconnect.none',
	shellCopies: shellCopies.size,
	notBlocked: blocked.filter(Boolean),
}));
`;

const ProjectTsconfig = {
	compilerOptions: {
		module: 'NodeNext',
		moduleResolution: 'NodeNext',
		target: 'es2024',
		strict: true,
		noEmit: true,
		allowImportingTsExtensions: true,
		skipLibCheck: true,
		types: [],
	},
	include: ['taskop.config.ts', 'entries.ts'],
};

// the consumer's view of the types, with the same entries the script imports
const EntriesTypes = `import type { ConsoleReporterOptions, Reporter, ReporterFactory } from 'taskop/reporters';
import { createConsoleReporter, createLogFileReporter, defineReporter } from 'taskop/reporters';
import type { MessageCatalog, RenderText } from 'taskop/messages';
import { CliMessages, renderError, renderText } from 'taskop/messages';

const options: ConsoleReporterOptions = { output: { write: (text: string) => text.length } };
const factory: ReporterFactory<ConsoleReporterOptions> = createConsoleReporter;
const render: RenderText = renderText;
const catalog: MessageCatalog<object> = CliMessages;
const dispose = (reporter: Reporter): void => reporter.dispose();

export const used = [options, factory, render, catalog, dispose, createLogFileReporter, defineReporter, renderError];
`;

const createProject = (root: string, manager: ManagerName, tarballs: Tarball[]): Project => {
	const directory = path.join(root, manager);
	const files: Record<string, string> = {
		'package.json': `${JSON.stringify(projectManifest(manager, tarballs), null, '\t')}\n`,
		'entries.mjs': EntriesScript,
		'entries.ts': EntriesTypes,
		'tsconfig.json': `${JSON.stringify(ProjectTsconfig, null, '\t')}\n`,
		...managerFiles(manager),
	};

	mkdirSync(path.join(directory, 'tarballs'), { recursive: true });
	copyFileSync(path.join(exampleDirectory, 'taskop.config.ts'), path.join(directory, 'taskop.config.ts'));
	tarballs.forEach((tarball) => {
		copyFileSync(tarball.filePath, path.join(directory, 'tarballs', path.basename(tarball.filePath)));
	});
	Object.entries(files).forEach(([name, content]) => {
		writeFileSync(path.join(directory, name), content);
	});

	return { manager, directory };
};

const yarnCommand = (toolsDirectory: string): string[] => {
	const yarnScript = path.join(toolsDirectory, 'node_modules/@yarnpkg/cli-dist/bin/yarn.js');

	if (!existsSync(yarnScript)) {
		mkdirSync(toolsDirectory, { recursive: true });
		run(
			'npm',
			['install', '--prefix', toolsDirectory, '--no-save', '--no-audit', '--no-fund', `@yarnpkg/cli-dist@${YarnVersion}`],
			toolsDirectory,
		);
	}

	return [process.execPath, yarnScript];
};

// how to install, run a bin of the project and run node in it with each manager
const managerCommands = (manager: ManagerName, yarn: () => string[]): { install: string[]; bin: string[]; node: string[] } => {
	switch (manager) {
		case 'npm':
			return { install: ['npm', 'install', '--no-audit', '--no-fund'], bin: ['npx', '--no-install'], node: ['node'] };
		case 'pnpm':
			return { install: ['pnpm', 'install'], bin: ['pnpm', 'exec'], node: ['node'] };
		case 'yarn':
		case 'yarn-pnp':
			return { install: [...yarn(), 'install'], bin: [...yarn(), 'run'], node: [...yarn(), 'node'] };
	}
};

const runIn = (project: Project, [command, ...args]: string[]): string => run(command ?? fail('no command'), args, project.directory);

// every installed copy, for the layouts with node_modules: pnpm keeps them in node_modules/.pnpm, symlinks are skipped
const installedCopies = (directory: string, name: string): string[] => {
	if (!existsSync(directory)) {
		return [];
	}

	return readdirSync(directory).flatMap((entry) => {
		const entryPath = path.join(directory, entry);

		if (lstatSync(entryPath).isSymbolicLink() || !lstatSync(entryPath).isDirectory()) {
			return [];
		}

		if (entry.startsWith('@') || entry === '.pnpm') {
			return installedCopies(entryPath, name);
		}

		const nested = installedCopies(path.join(entryPath, 'node_modules'), name);

		return entry === name ? [entryPath, ...nested] : nested;
	});
};

const smokeProject = (project: Project, yarn: () => string[]): void => {
	const commands = managerCommands(project.manager, yarn);

	step(`${project.manager}: install into ${project.directory}`);
	runIn(project, commands.install);

	const entries = JSON.parse(runIn(project, [...commands.node, 'entries.mjs'])) as EntriesResult;

	if (!entries.functions || !entries.rendered || entries.shellCopies !== 1 || entries.notBlocked.length > 0) {
		fail(`${project.manager}: the entries are wrong: ${JSON.stringify(entries)}`);
	}

	if (project.manager !== 'yarn-pnp') {
		const copies = installedCopies(path.join(project.directory, 'node_modules'), ShellPackage).map((copy) => realpathSync(copy));

		if (new Set(copies).size !== 1) {
			fail(`${project.manager}: ${String(new Set(copies).size)} copies of ${ShellPackage}: ${copies.join(', ')}`);
		}
	}

	console.log(`  entries load, one copy of ${ShellPackage}, deep imports are blocked`);

	const list = runIn(project, [...commands.bin, 'taskop', 'list']);
	const checkRun = runIn(project, [...commands.bin, 'taskop', 'run', 'system', '--check']);

	if (!list.includes('system') || !checkRun.includes('system:kernel') || !checkRun.includes('system:uptime')) {
		fail(`${project.manager}: unexpected output\n${list}\n${checkRun}`);
	}

	console.log('  taskop list and taskop run system --check passed');
};

const typecheckProject = (project: Project): void => {
	run(process.execPath, [path.join(repositoryRoot, 'node_modules/typescript/bin/tsc'), '--project', 'tsconfig.json'], project.directory);
	console.log(`  ${project.manager}: the config and the entries type-check against the installed packages`);
};

//// Main

const parseManagers = (value: string | undefined, all: boolean): ManagerName[] => {
	if (all) {
		return AllManagers;
	}

	const names = (value ?? 'npm').split(',').map((name) => name.trim());
	const unknown = names.filter((name) => !AllManagers.includes(name as ManagerName));

	if (unknown.length > 0) {
		fail(`unknown package managers: ${unknown.join(', ')}\n\n${usage}`);
	}

	return names as ManagerName[];
};

const main = (): void => {
	const { values } = parseArgs({
		options: {
			'managers': { type: 'string' },
			'all': { type: 'boolean', default: false },
			'out': { type: 'string' },
			'list-files': { type: 'boolean', default: false },
			'no-build': { type: 'boolean', default: false },
			'keep': { type: 'boolean', default: false },
			'help': { type: 'boolean', default: false },
		},
	});

	if (values.help) {
		console.log(usage);

		return;
	}

	const managers = parseManagers(values.managers, values.all);
	// outside the workspace, so nothing resolves from the repository's node_modules
	const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'taskop-smoke-')));
	const tarballDirectory = values.out === undefined ? path.join(root, 'tarballs') : path.resolve(values.out);
	let yarn: string[] | undefined;
	const getYarn = (): string[] => {
		if (yarn === undefined) {
			yarn = yarnCommand(path.join(root, 'tools'));
		}

		return yarn;
	};

	// old tarballs of another version would be checked and installed with the new ones
	if (existsSync(tarballDirectory) && readdirSync(tarballDirectory).length > 0) {
		rmSync(root, { recursive: true, force: true });
		fail(`${tarballDirectory} is not empty: give --out a new or empty directory`);
	}

	try {
		if (!values['no-build']) {
			step('build');
			run('pnpm', ['build'], repositoryRoot);
		}

		step(`pack into ${tarballDirectory}`);
		mkdirSync(tarballDirectory, { recursive: true });

		const tarballs = packAll(tarballDirectory);

		step('check the tarballs');
		tarballs.forEach((tarball) => {
			checkManifest(tarball);
			checkFiles(tarball, values['list-files']);
			lintTarball(tarball);
		});

		managers.forEach((manager, index) => {
			const project = createProject(root, manager, tarballs);

			smokeProject(project, getYarn);

			if (index === 0) {
				typecheckProject(project);
			}
		});

		console.log(`\n✓ the packages work when installed with ${managers.join(', ')}`);
	} finally {
		if (values.keep) {
			console.log(`\nKept ${root}`);
		} else {
			rmSync(root, { recursive: true, force: true });
		}
	}
};

main();
