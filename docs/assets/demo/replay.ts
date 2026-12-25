// Replays the README's "A quick look" output of `taskop run nginx` with taskop's console colors and spinner: the demo
// GIF needs no servers. `node replay.ts run nginx --check --diff` or `node replay.ts run nginx --diff`.

import { setTimeout as sleep } from 'node:timers/promises';

type HostName = 'web1' | 'web2';

type Status = 'ok' | 'changed' | 'would-change';

type Counter = Status | 'skipped' | 'failed';

type Paint = (text: string) => string;

type SpinnerText = () => string;

type Spinner = {
	owner: HostName;
	text: SpinnerText;
};

const checkMode = process.argv.includes('--check');

//// Colors: the picocolors codes of taskop's console theme

const paint = (open: number, close: number): Paint => (text) =>
	`\u001B[${String(open)}m${text}\u001B[${String(close)}m`;
const bold = paint(1, 22);
const dim = paint(2, 22);
const green = paint(32, 39);
const yellow = paint(33, 39);
const cyan = paint(36, 39);
const magenta = paint(35, 39);
// the colors taskop's hash of the host name gives web1 and web2
const HostColors: Record<HostName, Paint> = { web1: paint(95, 39), web2: paint(94, 39) };
const StatusColors: Record<Status, Paint> = { 'ok': green, 'changed': yellow, 'would-change': cyan };
const StatusSymbols: Record<Status, string> = { 'ok': '✓', 'changed': '✓', 'would-change': '~' };

const host = (name: HostName): string => HostColors[name](`[${name}]`);
const symbol = (status: Status): string => StatusColors[status](StatusSymbols[status]);
const statusText = (status: Status): string => StatusColors[status](status);
const outcome = (label: string, status: Status, duration: string): string => (
	`${symbol(status)} ${label}  ${statusText(status)}  ${dim(duration)}`
);
const line = (name: HostName, text: string): string => `${host(name)} ${text}`;

//// Spinner: a live line at the bottom, everything else is written above it

const SpinnerFrames = ['◒', '◐', '◓', '◑'];
const SpinnerFrameMs = 80;

const spinnerState: { spinner: Spinner | undefined; frame: number; drawn: boolean } = {
	spinner: undefined,
	frame: 0,
	drawn: false,
};

const clearSpinner = (): void => {
	if (spinnerState.drawn) {
		process.stdout.write('\r\u001B[2K');
		spinnerState.drawn = false;
	}
};

const drawSpinner = (): void => {
	const { spinner, frame } = spinnerState;

	if (spinner !== undefined) {
		const frameSymbol = SpinnerFrames[frame % SpinnerFrames.length] ?? '';

		process.stdout.write(`${host(spinner.owner)} ${magenta(frameSymbol)} ${spinner.text()}`);
		spinnerState.drawn = true;
	}
};

const spinnerTimer = setInterval(
	() => {
		spinnerState.frame += 1;
		clearSpinner();
		drawSpinner();
	},
	SpinnerFrameMs,
);

const spin = (owner: HostName, text: string | SpinnerText): void => {
	spinnerState.spinner = { owner, text: typeof text === 'string' ? (): string => text : text };
	clearSpinner();
	drawSpinner();
};

const stopSpinner = (): void => {
	spinnerState.spinner = undefined;
	clearSpinner();
};

const print = (...lines: string[]): void => {
	clearSpinner();
	process.stdout.write(`${lines.join('\n')}\n`);
	drawSpinner();
};

//// Shared parts

const diffLines = (name: HostName): string[] => [
	dim('--- /etc/nginx/sites-enabled/app.conf'),
	dim('+++ /etc/nginx/sites-enabled/app.conf'),
	cyan('@@ -1,0 +1,5 @@'),
	...['+server {', '+\tlisten 80;', '+\tserver_name web2.example.com;', '+\troot /srv/app;', '+}'].map(green),
]
	.map((text) => line(name, `    ${text}`));

const counters = (values: Counts): string =>
	Object.entries(values)
		.map(([key, count]) => {
			const text = `${key}=${String(count)}`;

			if (count > 0 && key in StatusColors) {
				return StatusColors[key as Status](text);
			}

			return dim(text);
		})
		.join('  ');

type Counts = Partial<Record<Counter, number>>;

const summaryLine = (name: HostName, status: Status, values: Counts, duration: string): string => (
	`  ${host(name)} ${symbol(status)} tasks: ${counters(values)}  ${dim(duration)}`
);

const header = async (): Promise<void> => {
	await sleep(180);
	print('Config taskop.config.ts loaded in 180 ms (node)');
	print(
		bold(checkMode ? 'Plan (--check --diff):' : 'Plan (--diff):'),
		`  ${host('web1')} nginx:packages, nginx:site`,
		`  ${host('web2')} nginx:packages, nginx:site`,
		'',
	);
	spin('web1', 'connecting');
	await sleep(410);
	print(line('web1', `${dim('connected, new connection')}  ${dim('410ms')}`));
	spin('web2', 'connecting');
	await sleep(450);
	print(line('web2', `${dim('connected, new connection')}  ${dim('450ms')}`));
};

// web1 is already in shape: the same in both runs
const web1Run = async (): Promise<void> => {
	print('', line('web1', dim('▶ nginx:packages')));
	spin('web1', 'nginx:packages');
	await sleep(85);
	print(
		line('web1', `  ${outcome('apt packages: nginx', 'ok', '85ms')}`),
		line('web1', outcome('nginx:packages', 'ok', '85ms')),
		'',
		line('web1', dim('▶ nginx:site')),
	);
	spin('web1', 'nginx:site');
	await sleep(60);
	print(
		line('web1', `  ${outcome('file /etc/nginx/sites-enabled/app.conf', 'ok', '60ms')}`),
		line('web1', outcome('nginx:site', 'ok', '60ms')),
		line('web1', `${bold('■')} ${statusText('ok')}  ${dim('145ms')}`),
	);
};

//// --check --diff: web2 would change, nothing runs there

const checkRun = async (): Promise<void> => {
	await web1Run();
	print('', line('web2', dim('▶ nginx:packages')));
	spin('web2', 'nginx:packages');
	await sleep(90);
	print(
		line('web2', `  ${outcome('apt packages: nginx', 'would-change', '90ms')}`),
		line('web2', outcome('nginx:packages', 'would-change', '90ms')),
		'',
		line('web2', dim('▶ nginx:site')),
	);
	spin('web2', 'nginx:site');
	await sleep(70);
	print(
		line('web2', `  ${outcome('new file /etc/nginx/sites-enabled/app.conf', 'would-change', '70ms')}`),
		...diffLines('web2'),
		line('web2', outcome('nginx:site', 'would-change', '70ms')),
		line('web2', `${bold('■')} ${statusText('would-change')}  ${dim('160ms')}`),
	);
	stopSpinner();
	print(
		'',
		bold('Summary:'),
		summaryLine('web1', 'ok', { 'ok': 2, 'changed': 0, 'would-change': 0, 'skipped': 0, 'failed': 0 }, '145ms'),
		summaryLine('web2', 'would-change', { 'ok': 0, 'changed': 0, 'would-change': 2, 'skipped': 0, 'failed': 0 }, '160ms'),
		`Total time: ${dim('1.4s')}`,
		'Log: .taskop/logs/2026-12-25T00-08-41.307Z-nginx.ndjson',
	);
};

//// --diff: the README's output

// apt runs 2.6 s here instead of 6.8 s: the spinner's timer runs faster by the same factor, so it ends near 6.8s
const AptRealMs = 2600;
const AptShownMs = 6800;

const aptSpinnerText = (startedAt: number): SpinnerText => (): string => {
	const shownMs = (Date.now() - startedAt) * AptShownMs / AptRealMs;

	if (shownMs < 1000) {
		return 'nginx:packages · apt-get install';
	}

	return `nginx:packages · apt-get install ${(shownMs / 1000).toFixed(1)}s`;
};

const applyRun = async (): Promise<void> => {
	await web1Run();
	print('', line('web2', dim('▶ nginx:packages')));
	spin('web2', 'nginx:packages');
	await sleep(90);
	spin('web2', aptSpinnerText(Date.now()));
	await sleep(300);
	print(line('web2', `    ${dim('│')} Reading package lists...`));
	await sleep(AptRealMs - 450);
	print(line('web2', `    ${dim('│')} Setting up nginx (1.24.0-2ubuntu7.1) ...`));
	await sleep(150);
	print(
		line('web2', `    apt-get install  ${dim('6.8s')}`),
		line('web2', `  ${outcome('apt packages: nginx', 'changed', '6.9s')}`),
		line('web2', outcome('nginx:packages', 'changed', '6.9s')),
		'',
		line('web2', dim('▶ nginx:site')),
	);
	spin('web2', 'nginx:site');
	await sleep(140);
	print(
		line('web2', `  ${outcome('new file /etc/nginx/sites-enabled/app.conf', 'changed', '140ms')}`),
		...diffLines('web2'),
		line('web2', outcome('nginx:site', 'changed', '140ms')),
		line('web2', dim('▶ deferred restart-nginx')),
	);
	spin('web2', 'deferred restart-nginx · systemctl');
	await sleep(310);
	print(
		line('web2', `  systemctl  ${dim('310ms')}`),
		line('web2', outcome('deferred restart-nginx', 'changed', '310ms')),
		line('web2', `${bold('■')} ${statusText('changed')}  ${dim('7.4s')}`),
	);
	stopSpinner();
	print(
		'',
		bold('Summary:'),
		summaryLine('web1', 'ok', { ok: 2, changed: 0, skipped: 0, failed: 0 }, '145ms'),
		`${summaryLine('web2', 'changed', { ok: 0, changed: 3, skipped: 0, failed: 0 }, '7.4s')}  deferred: restart-nginx`,
		`Total time: ${dim('8.4s')}`,
		'Log: .taskop/logs/2026-12-25T00-08-59.821Z-nginx.ndjson',
	);
};

await header();
await (checkMode ? checkRun() : applyRun());
clearInterval(spinnerTimer);
