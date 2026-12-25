import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { HostilePayloads, HostileTemplates } from '../src/shell/hostile-templates.test-utils.ts';
import { LegitPayloads, LegitTemplates } from '../src/shell/legit-templates.test-utils.ts';
import type { ShellName } from '../src/shell/legit-templates.test-utils.ts';
import type { RawShell } from '../src/shell/raw-shell.ts';
import { toScript } from '../src/shell/to-script.ts';
import { UnsafeInterpolationError } from '../src/shell/unsafe-interpolation-error.ts';

// The tests run only the bash and dash of the machine, while the scripts run on hosts with bash 4.4 to 5.3, dash or
// busybox ash, which read some constructs differently: a check of where a value lands is only as good as the shells it
// was tried on. Docker gives those shells without installing them; that is slow and needs Docker, so it is opt-in.

interface Target {
	readonly label: string;
	readonly image: string;
	readonly shell: string;
	// which templates it takes: `dash` — the POSIX ones
	readonly kind: ShellName;
}

interface GateCase {
	readonly name: string;
	readonly script: string;
	// the exact stdout of a legit template; a hostile one has none
	readonly expected?: string;
}

interface TargetResult {
	readonly target: Target;
	readonly cases: number;
	readonly failures: readonly string[];
}

const Targets: readonly Target[] = [
	{ label: 'bash 4.4', image: 'bash:4.4', shell: 'bash', kind: 'bash' },
	{ label: 'bash 5.0', image: 'bash:5.0', shell: 'bash', kind: 'bash' },
	{ label: 'bash 5.2', image: 'bash:5.2', shell: 'bash', kind: 'bash' },
	{ label: 'bash 5.3', image: 'bash:5.3', shell: 'bash', kind: 'bash' },
	{ label: 'dash (Debian)', image: 'debian:stable-slim', shell: 'dash', kind: 'dash' },
	{ label: 'busybox ash (Alpine)', image: 'alpine:latest', shell: 'ash', kind: 'dash' },
];

// Each script runs in a directory of its own, apart from the scripts and the outputs: a value like `*` may remove
// what is around it. `$0` is the shell under test.
const RunnerScript = [
	'cd /gate || exit 1',
	'for script in scripts/*.sh; do',
	'	name=${script#scripts/}',
	'	name=${name%.sh}',
	'	mkdir "runs/$name"',
	'	(cd "runs/$name" && timeout 20 "$0" "/gate/$script") </dev/null >"out/$name" 2>/dev/null',
	'done',
].join('\n');

const MaxShownFailures = 30;

// `1`: no Docker is a failure, not a skip — for CI, where a skip would pass unnoticed
const RequiredVariable = 'TASKOP_SHELL_GATE_REQUIRED';

const acceptedScript = (build: (value: string) => RawShell, payload: string): string | undefined => {
	try {
		return toScript(build(payload));
	} catch (error) {
		if (error instanceof UnsafeInterpolationError) {
			return undefined;
		}

		throw error;
	}
};

const casesFor = (kind: ShellName): GateCase[] => {
	const hostile = HostileTemplates.flatMap(([name, build]) => HostilePayloads.flatMap((payload): GateCase[] => {
		const script = acceptedScript(build, payload);

		return script === undefined ? [] : [{ name: `${name} | ${JSON.stringify(payload)}`, script }];
	}));
	const legit = LegitTemplates
		.filter(({ shells }) => shells.includes(kind))
		.flatMap(({ name, build, printed }) => LegitPayloads.map((payload): GateCase => ({
			name: `${name} | ${JSON.stringify(payload)}`,
			script: toScript(build(payload)),
			expected: printed(payload).map((argument) => `${argument}\0`).join(''),
		})));

	return [...hostile, ...legit];
};

const isDockerAvailable = (): boolean => {
	try {
		execFileSync('docker', ['info'], { stdio: 'ignore' });

		return true;
	} catch {
		return false;
	}
};

const caseFileName = (index: number): string => String(index).padStart(5, '0');

const writeCases = (directory: string, cases: readonly GateCase[]): void => {
	['scripts', 'runs', 'out'].forEach((folder) => {
		mkdirSync(path.join(directory, folder));
	});
	cases.forEach(({ script }, index) => {
		writeFileSync(path.join(directory, 'scripts', `${caseFileName(index)}.sh`), script);
	});
};

const failureOf = (result: string, gateCase: GateCase, index: number): string | undefined => {
	const pwned = readdirSync(path.join(result, 'runs', caseFileName(index))).filter((name) => name.startsWith('pwned'));

	if (pwned.length > 0) {
		return `PWNED ${gateCase.name}: ${pwned.join(', ')}`;
	}

	if (gateCase.expected === undefined) {
		return undefined;
	}

	const output = readFileSync(path.join(result, 'out', caseFileName(index)), 'utf8');

	if (output !== gateCase.expected) {
		return `WRONG ${gateCase.name}: printed ${JSON.stringify(output)}, expected ${JSON.stringify(gateCase.expected)}`;
	}

	return undefined;
};

const runTarget = (target: Target, workDirectory: string): TargetResult => {
	const cases = casesFor(target.kind);
	const input = path.join(workDirectory, `${target.image.replace(/\W/g, '-')}-in`);
	const result = path.join(workDirectory, `${target.image.replace(/\W/g, '-')}-out`);

	mkdirSync(input);
	writeCases(input, cases);
	execFileSync('docker', ['pull', '--quiet', target.image], { stdio: 'ignore' });

	const container = execFileSync('docker', ['run', '--detach', '--rm', target.image, 'sleep', '3600'], { encoding: 'utf8' }).trim();

	try {
		execFileSync('docker', ['cp', input, `${container}:/gate`], { stdio: 'ignore' });
		execFileSync('docker', ['exec', container, target.shell, '-c', RunnerScript], { stdio: 'ignore', timeout: 1_800_000 });
		execFileSync('docker', ['cp', `${container}:/gate`, result], { stdio: 'ignore' });
	} finally {
		execFileSync('docker', ['rm', '--force', container], { stdio: 'ignore' });
	}

	const failures = cases.flatMap((gateCase, index) => {
		const failure = failureOf(result, gateCase, index);

		return failure === undefined ? [] : [failure];
	});

	return { target, cases: cases.length, failures };
};

const main = (): number => {
	const dockerAvailable = isDockerAvailable();

	if (!dockerAvailable && process.env[RequiredVariable] === '1') {
		console.log(`shell gate: failed, Docker is not available and ${RequiredVariable}=1 requires it`);

		return 1;
	}

	if (!dockerAvailable) {
		console.log('shell gate: skipped, Docker is not available (start Docker and run `pnpm test:shells` again)');

		return 0;
	}

	const workDirectory = mkdtempSync(path.join(tmpdir(), 'taskop-shell-gate-'));

	try {
		const results = Targets.map((target): TargetResult => {
			const result = runTarget(target, workDirectory);

			console.log(`${target.label}: ${result.cases - result.failures.length}/${result.cases} passed`);
			result.failures.slice(0, MaxShownFailures).forEach((failure) => {
				console.log(`  ${failure}`);
			});

			return result;
		});

		return results.some(({ failures }) => failures.length > 0) ? 1 : 0;
	} finally {
		rmSync(workDirectory, { recursive: true, force: true });
	}
};

process.exitCode = main();
