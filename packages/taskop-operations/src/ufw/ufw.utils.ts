import type { AddedRule, AddedRules } from 'taskop-shell';

import type { UfwAllowOptions } from './ufw.types.ts';

// The same form `ufw show added` prints the rule in, so the check is a plain comparison of lines.
export const allowRuleArguments = ({ port, proto, from }: UfwAllowOptions): string[] => (
	from === undefined
		? [proto ? `${port}/${proto}` : String(port)]
		: ['from', from, 'to', 'any', 'port', String(port), ...(proto ? ['proto', proto] : [])]
);

export interface UfwRulesPlan {
	// arguments of `ufw allow`
	readonly add: readonly (readonly string[])[];
	// arguments of `ufw delete`
	readonly remove: readonly (readonly string[])[];
	// extra rules kept because they open the port used by the current connection
	readonly protected: readonly (readonly string[])[];
}

// `2222` and `2222/tcp` are different rules for ufw (the first one is tcp and udp), so the protocol stays in the key;
// the same rule in another notation (`port` as a number or a string, `from any`, pairs in another order) gets the same key.
const ruleKey = ({ port, proto, from }: Pick<UfwAllowOptions, 'from' | 'port' | 'proto'>): string =>
	[String(port), proto ?? 'any', from === undefined || from === 'any' ? 'any' : from].join(' ');

export const hasAllowRule = (current: AddedRules, rule: UfwAllowOptions): boolean =>
	current.rules.some((added) => ruleKey(added) === ruleKey(rule));

// ssh is tcp: a udp rule for the same port opens nothing for the connection
const opensPort = ({ port, proto }: Pick<UfwAllowOptions, 'port' | 'proto'>, connectionPort: number): boolean => {
	const [first, last = first] = String(port).split(':').map(Number);

	return proto !== 'udp' && connectionPort >= first && connectionPort <= last;
};

// Missing rules first, then the extra ones: replacing `2222` with `2222/tcp` never leaves the port closed.
// An extra rule for the current connection port is kept only when no described rule opens that port from anywhere —
// a guard against a list that forgot ssh, not against replacing the rule with another one.
export const planUfwRules = (current: AddedRules, desired: readonly UfwAllowOptions[], connectionPort: number): UfwRulesPlan => {
	const desiredByKey = new Map(desired.map((rule) => [ruleKey(rule), rule]));
	const extra = current.rules.filter((rule) => !desiredByKey.has(ruleKey(rule)));
	const connectionDescribed = desired.some((rule) => rule.from === undefined && opensPort(rule, connectionPort));
	const isProtected = (rule: AddedRule): boolean => !connectionDescribed && opensPort(rule, connectionPort);

	return {
		add: [...desiredByKey.values()]
			.filter((rule) => !hasAllowRule(current, rule))
			.map(allowRuleArguments),
		remove: extra
			.filter((rule) => !isProtected(rule))
			.map((rule) => rule.arguments),
		protected: extra
			.filter(isProtected)
			.map((rule) => rule.arguments),
	};
};
