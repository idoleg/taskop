import { Option } from 'commander';
import type { Command } from 'commander';

import { cliText } from '../../messages/index.ts';

import type { CliOptionName } from '../../messages/index.ts';
import { FileConfigLoaderNames } from '../cli.constants.ts';

import { parseList, parseTimeout, parseVar } from './option-parsers.ts';

/** Help text for an option, from the CLI's catalog. */
export const optionHelp = (option: CliOptionName): string => cliText('cli.help.option', { option });

/** Adds the options every command takes. */
export const addCommonOptions = (command: Command): Command =>
	command
		.option('--config <path>', optionHelp('config'))
		.addOption(new Option('--loader <name>', optionHelp('loader'))
			.choices(FileConfigLoaderNames))
		.option('--verbose', optionHelp('verbose'));

//// Options of several commands

export const hostsOption = (description: CliOptionName = 'hosts'): Option =>
	new Option('--hosts <names>', optionHelp(description))
		.argParser(parseList);

export const requiredHostsOption = (): Option =>
	hostsOption()
		.makeOptionMandatory();

export const bootstrapOption = (): Option =>
	new Option('--bootstrap', optionHelp('bootstrap'));

export const failFastOption = (): Option =>
	new Option('--fail-fast', optionHelp('fail-fast'));

export const slowestOption = (): Option =>
	new Option('--slowest', optionHelp('slowest'));

export const timeoutOption = (description: CliOptionName): Option =>
	new Option('--timeout <duration>', optionHelp(description))
		.argParser(parseTimeout);

export const varOption = (description: CliOptionName): Option =>
	new Option('--var <key=value>', optionHelp(description))
		.argParser(parseVar);
