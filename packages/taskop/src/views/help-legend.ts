import picocolors from 'picocolors';

import { formatLeader, StatusColors } from '../format/index.ts';
import type { Colors, Paint } from '../format/index.ts';
import { cliText } from '../messages/index.ts';
import type { CliLegendEntry } from '../messages/index.ts';

// the longest term, `base:sshd!, @flow!`: descriptions start two columns after it
const TermWidth = 18;

const legend = (entry: CliLegendEntry): string => cliText('cli.help.legend', { entry });

/**
 * What the symbols of selectors and of the output mean: shown after `taskop --help`, `taskop run --help` and plain `taskop`.
 * The colors are those of the help and of the output itself.
 */
const formatSymbolsLegend = (colors: Colors): string => {
	const row = (term: string, paintTerm: Paint, entry: CliLegendEntry): string => (
		`  ${paintTerm(term)}${formatLeader(TermWidth - term.length, colors.dim)}${legend(entry)}`
	);
	const status = (symbol: string, word: keyof typeof StatusColors): string => colors[StatusColors[word]](`${symbol} ${word}`);

	return [
		'',
		colors.bold(legend('selectors')),
		row('base', colors.cyan, 'module'),
		row('base:sshd', colors.cyan, 'task'),
		row(':reboot', colors.cyan, 'root-task'),
		row('base:*, *:ufw', colors.cyan, 'glob'),
		row('@setup', colors.cyan, 'flow'),
		row('base:sshd!, @flow!', colors.cyan, 'confirm'),
		colors.dim(`  ${legend('order')}`),
		colors.dim(`  ${legend('dependencies')}`),
		'',
		colors.bold(legend('arguments')),
		`  ${legend('positional')}`,
		row('--hosts, --tags', colors.green, 'plural'),
		row('--var key=value', colors.green, 'singular'),
		'',
		colors.bold(legend('output')),
		row('! reason', colors.yellow, 'dangerous'),
		row('#tag', colors.dim, 'tag'),
		row('app:health#2', colors.cyan, 'repeat'),
		`  ${status('✓', 'ok')} / ${colors[StatusColors.changed]('changed')}, ${status('~', 'would-change')} (--check), `
		+ `${status('-', 'skipped')}, ${status('✗', 'failed')} — ${legend('statuses')}`,
		'',
	].join('\n');
};

// always in colors: commander strips them for an output without colors, as it does with the help itself
export const SymbolsLegend = formatSymbolsLegend(picocolors.createColors(true));
