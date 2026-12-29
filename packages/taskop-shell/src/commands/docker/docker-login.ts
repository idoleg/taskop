import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

// The first `"auth": "…"` after the `"<registry>":` key, on its line or the following ones, up to the closing `}`;
// docker writes the file indented, other tools — on one line. Not a JSON parser (no jq on the host, see README):
// anything unexpected yields nothing, and nothing means «log in again», never a skipped login.
const AuthOfRegistryScript = `{
	line = $0
	if (!inside) {
		at = index(line, key ":")
		if (at == 0) next
		inside = 1
		line = substr(line, at + length(key) + 1)
	}
	if (match(line, /"auth"[[:space:]]*:[[:space:]]*"[^"]*"/)) {
		value = substr(line, RSTART, RLENGTH)
		sub(/^"auth"[[:space:]]*:[[:space:]]*"/, "", value)
		sub(/"$/, "", value)
		print value
		exit
	}
	if (index(line, "}")) exit
}`;

const NotLoggedIn = 1;

/**
 * Whether the stored credentials of a registry are the expected ones. stdin: the expected `auth` (base64 of
 * `user:password`); it is compared inside bash and never printed. With a credential helper `auths` holds no `auth`,
 * so the answer is «no» and the login runs every time.
 */
export const dockerLoginCheck = defineCommand({
	name: 'docker login check',
	readOnly: true,
	signature: 'expected="$(cat)"',
	exitCodes: [0, NotLoggedIn],
	build: (registry: string) => rawShell`expected="$(cat)"
config="\${DOCKER_CONFIG:-$HOME/.docker}/config.json"
test -s "$config"
actual="$(awk -v key=${`"${registry}"`} ${AuthOfRegistryScript} "$config")"
test -n "$actual" && test "$actual" = "$expected"`,
	parse: ({ exitCode }): boolean => exitCode === 0,
});

/** stdin: the username line, then the password; the username may come from a secret store too, so it is no argument. */
export const dockerLogin = defineCommand({
	name: 'docker login',
	readOnly: false,
	signature: 'read -r username',
	build: (registry: string) => rawShell`read -r username && docker login --username "$username" --password-stdin -- ${registry}`,
});
