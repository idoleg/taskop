import { outputLines, parseRows } from '../../output/index.ts';
import { joinCommands, rawShell } from '../../shell/index.ts';

import type { RawShell } from '../../shell/index.ts';
import { defineCommand } from '../define-command.ts';

import { AptLockTimeoutOptions, AptPeriodicDirectory, AptUpdateStampPath } from './apt.constants.ts';
import type { AptUpgradeVerb } from './apt.types.ts';

const UnknownPackage = 1;

/**
 * Which of the packages are installed, without the architecture (`curl:amd64` → `curl`). An unknown package is not
 * an error: it is simply not installed. `config-files` (removed, the config kept) is not installed either.
 */
export const dpkgQueryInstalled = defineCommand({
	name: 'dpkg-query',
	readOnly: true,
	exitCodes: [0, UnknownPackage],
	build: (names: readonly string[]) => rawShell`dpkg-query -W -f='\${Package} \${db:Status-Status}\\n' -- ${names} 2>/dev/null`,
	parse: ({ stdout }): string[] => (
		parseRows(stdout, ['name', 'status'], { separator: 'whitespace' })
			.filter(({ status }) => status === 'installed')
			.map(({ name }) => name.replace(/:.*$/, ''))
	),
});

/** Milliseconds since the last successful `apt-get update` by its stamp; no stamp — as old as the epoch. */
export const aptUpdateAge = defineCommand({
	name: 'apt update age',
	readOnly: true,
	signature: 'stamp=$(stat',
	// the path outside the arithmetic: the check rejects a value whose output arithmetic would evaluate
	build: () => rawShell`stamp=$(stat -c %Y ${AptUpdateStampPath} 2>/dev/null || echo 0); echo $(( $(date +%s) - stamp ))`,
	parse: ({ stdout }): number => {
		const seconds = Number(stdout.trim());

		return stdout.trim() !== '' && Number.isFinite(seconds) ? seconds * 1000 : Number.POSITIVE_INFINITY;
	},
});

/** Updates the lists and touches the stamp: Debian's apt doesn't touch it on a manual update (Ubuntu's update-notifier does). */
export const aptGetUpdate = defineCommand({
	name: 'apt-get update',
	readOnly: false,
	signature: `apt-get ${AptLockTimeoutOptions.join(' ')} update`,
	build: () => joinCommands([
		rawShell`apt-get ${AptLockTimeoutOptions} update`,
		rawShell`mkdir -p ${AptPeriodicDirectory}`,
		rawShell`touch ${AptUpdateStampPath}`,
	]),
});

/** The packages an upgrade would install: `-s` only simulates, so it is read-only and runs in `--check`. */
export const aptUpgradeSimulation = defineCommand({
	name: 'apt-get -s',
	readOnly: true,
	signature: `apt-get ${AptLockTimeoutOptions.join(' ')} -s`,
	build: (verb: AptUpgradeVerb) => rawShell`apt-get ${AptLockTimeoutOptions} -s ${verb}`,
	// `Inst libc6 [2.36-9] (2.36-9+deb12u9 Debian-Security:12/stable-security [arm64])`
	parse: ({ stdout }): string[] => (
		outputLines(stdout)
			.filter((line) => line.startsWith('Inst '))
			.map((line) => line.split(/\s+/)[1])
	),
});

// Exported, not only set for the command: a plain shell variable doesn't reach apt-get and dpkg, which then still ask questions.
const noninteractive = (command: RawShell): RawShell => rawShell`export DEBIAN_FRONTEND=noninteractive; ${command}`;

const NoninteractiveSignature = `export DEBIAN_FRONTEND=noninteractive; apt-get ${AptLockTimeoutOptions.join(' ')}`;

/** Installs packages without questions. */
export const aptGetInstall = defineCommand({
	name: 'apt-get install',
	readOnly: false,
	signature: `${NoninteractiveSignature} install`,
	build: (names: readonly string[]) => noninteractive(rawShell`apt-get ${AptLockTimeoutOptions} install -y -- ${names}`),
});

// `confdef`/`confold`: a config file changed on the host is kept instead of a question nobody can answer.
const KeepConfigOptions = ['-o', 'Dpkg::Options::=--force-confdef', '-o', 'Dpkg::Options::=--force-confold'];

/** Upgrades the packages without questions, keeping the configs changed on the host. */
export const aptGetUpgrade = defineCommand({
	name: 'apt-get upgrade',
	readOnly: false,
	signature: `${NoninteractiveSignature} -y`,
	build: (verb: AptUpgradeVerb) => noninteractive(rawShell`apt-get ${AptLockTimeoutOptions} -y ${KeepConfigOptions} ${verb}`),
});
