import { outputLines } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { ProgramNotFound } from '../command.constants.ts';
import { defineCommand } from '../define-command.ts';

import type { AddedRule, AddedRules, UfwDefaultPolicies, UfwPolicy, UfwProtocol } from './ufw.types.ts';

const PortPattern = /^\d+(:\d+)?$/;

const parseProto = (value: string | undefined): UfwProtocol | undefined | false => {
	if (value === undefined) {
		return undefined;
	}

	return value === 'tcp' || value === 'udp' ? value : false;
};

// `2222`, `2222/tcp`, `6000:6007/udp`
const parseSimple = (target: string): Omit<AddedRule, 'arguments'> | undefined => {
	const [port, protoText, ...rest] = target.split('/');
	const proto = parseProto(protoText);

	return PortPattern.test(port) && proto !== false && rest.length === 0 ? { port, proto } : undefined;
};

// `from <address> to any port <port> [proto <proto>]`, the pairs in any order; anything else — not ours
const parsePairs = (tokens: readonly string[]): Omit<AddedRule, 'arguments'> | undefined => {
	if (tokens.length % 2 !== 0) {
		return undefined;
	}

	const pairs = new Map(tokens.flatMap((token, index) => (index % 2 === 0 ? [[token, tokens[index + 1]] as const] : [])));
	const known = [...pairs.keys()].every((key) => ['from', 'to', 'port', 'proto'].includes(key));
	const port = pairs.get('port');
	const proto = parseProto(pairs.get('proto'));
	const from = pairs.get('from');

	if (!known || port === undefined || !PortPattern.test(port) || proto === false || (pairs.get('to') ?? 'any') !== 'any') {
		return undefined;
	}

	return { port, proto, from: from === 'any' ? undefined : from };
};

/**
 * The rules ufw keeps, also while it is inactive: each as the `ufw …` line that would add it.
 * Only `allow` by port (and source) is understood; any other rule is `unmanaged`.
 */
export const ufwShowAdded = defineCommand({
	name: 'ufw show added',
	readOnly: true,
	build: () => rawShell`ufw show added`,
	parse: ({ stdout }): AddedRules => (
		outputLines(stdout)
			.map((line) => line.trim())
			.filter((line) => line.startsWith('ufw '))
			.reduce<AddedRules>((result, line) => {
				const [, action, ...tokens] = line.split(/\s+/);
				const parsed = action === 'allow' && tokens.length === 1 ? parseSimple(tokens[0]) : undefined;
				const rule = parsed ?? (action === 'allow' ? parsePairs(tokens) : undefined);

				return rule
					? { ...result, rules: [...result.rules, { ...rule, arguments: [action, ...tokens] }] }
					: { ...result, unmanaged: [...result.unmanaged, line] };
			}, { rules: [], unmanaged: [] })
	),
});

// `ufw status verbose` prints nothing about defaults while ufw is inactive; `ufw default` keeps them here.
const UfwDefaultsPath = '/etc/default/ufw';

const NoMatch = 1;
const NoFile = 2;

const IptablesPolicies: Readonly<Record<string, UfwPolicy>> = { ACCEPT: 'allow', DROP: 'deny', REJECT: 'reject' };

/** The default incoming and outgoing policies; without ufw (no `/etc/default/ufw`) — none. */
export const ufwDefaults = defineCommand({
	name: 'ufw defaults',
	readOnly: true,
	signature: 'grep -E',
	exitCodes: [0, NoMatch, NoFile],
	build: () => rawShell`grep -E '^DEFAULT_(INPUT|OUTPUT)_POLICY=' ${UfwDefaultsPath}`,
	parse: ({ stdout }): UfwDefaultPolicies => {
		const policy = (name: string): UfwPolicy | undefined => {
			const value = new RegExp(`^DEFAULT_${name}_POLICY="?(\\w+)"?`, 'm').exec(stdout)?.[1];

			return value === undefined ? undefined : IptablesPolicies[value];
		};

		return { incoming: policy('INPUT'), outgoing: policy('OUTPUT') };
	},
});

// ufw run by a user that is not root
const NotRoot = 1;

/** Whether ufw filters now; `false` also without ufw, or without the rights to ask. */
export const ufwStatus = defineCommand({
	name: 'ufw status',
	readOnly: true,
	exitCodes: [0, NotRoot, ProgramNotFound],
	build: () => rawShell`ufw status`,
	parse: ({ stdout, exitCode }): boolean => exitCode === 0 && outputLines(stdout)[0]?.trim() === 'Status: active',
});
