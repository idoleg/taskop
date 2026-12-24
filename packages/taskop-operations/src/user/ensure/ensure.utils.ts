import path from 'node:path';

import { OperationError } from '../../shared/index.ts';

import type { AuthorizedKeyProblem } from '../../shared/index.ts';
import type { UserState } from '../user.types.ts';

// what `useradd` accepts on Debian, without the `$` of machine accounts
const UserNamePattern = /^[a-z_][a-z0-9_-]{0,31}$/;

export const assertUserName = (name: string): void => {
	if (!UserNamePattern.test(name)) {
		throw new OperationError('operations.user.invalid-name', { name });
	}
};

export const sameGroups = (actual: readonly string[], expected: readonly string[]): boolean => {
	const actualSet = new Set(actual);
	const expectedSet = new Set(expected);

	return actualSet.size === expectedSet.size && [...expectedSet].every((group) => actualSet.has(group));
};

// In `--check` a user that doesn't exist yet: what `useradd --create-home` would make of it
export const plannedUserState = (name: string, { shell, groups }: { shell?: string; groups?: readonly string[] }): UserState => ({
	home: path.posix.join('/home', name),
	shell: shell ?? '',
	primaryGroup: name,
	groups: groups ?? [],
});

const KeyTypes = new Set([
	'ssh-ed25519',
	'ssh-rsa',
	'ssh-dss',
	'ecdsa-sha2-nistp256',
	'ecdsa-sha2-nistp384',
	'ecdsa-sha2-nistp521',
	'sk-ssh-ed25519@openssh.com',
	'sk-ecdsa-sha2-nistp256@openssh.com',
]);

const CertificateSuffix = '-cert-v01@openssh.com';

// `ssh-ed25519-cert-v01@openssh.com` is the certificate of `ssh-ed25519`, `sk-ssh-ed25519-cert-v01@…` — of `sk-ssh-ed25519@…`
const isKeyType = (token: string): boolean => {
	const base = token.endsWith(CertificateSuffix) ? token.slice(0, -CertificateSuffix.length) : token;

	return KeyTypes.has(base) || KeyTypes.has(`${base}@openssh.com`);
};

// options may hold quoted spaces: `command="a b"`
const TokenPattern = /(?:[^\s"]|"(?:[^"\\]|\\.)*")+/g;

const Base64Pattern = /^[A-Za-z0-9+/]+={0,2}$/;

// The blob starts with the length-prefixed type: a key cut off or pasted from the wrong field doesn't pass.
const blobMatchesType = (blob: string, type: string): boolean => {
	if (!Base64Pattern.test(blob)) {
		return false;
	}

	const decoded = Buffer.from(blob, 'base64');

	if (decoded.length < 4) {
		return false;
	}

	const typeLength = decoded.readUInt32BE(0);

	return decoded.length > 4 + typeLength && decoded.toString('latin1', 4, 4 + typeLength) === type;
};

// `position` counts from 1
const findKeyProblem = (key: string, position: number): AuthorizedKeyProblem | undefined => {
	if (/PRIVATE KEY/.test(key)) {
		return { code: 'operations.user.key-private', params: { position } };
	}

	if (/[\n\r]/.test(key)) {
		return { code: 'operations.user.key-multiline', params: { position } };
	}

	const tokens = key.match(TokenPattern) ?? [];
	// a line is `[options] type blob [comment]`; options have no unquoted spaces, so the type is the 1st or the 2nd token
	const typeIndex = tokens.findIndex(isKeyType);

	if (typeIndex === -1 || typeIndex > 1) {
		return { code: 'operations.user.key-not-a-line', params: { position } };
	}

	return blobMatchesType(tokens[typeIndex + 1] ?? '', tokens[typeIndex])
		? undefined
		: { code: 'operations.user.key-broken', params: { position, type: tokens[typeIndex] } };
};

// Names the position, not the line: a private key pasted by mistake must not end up in the log.
export const assertAuthorizedKeys = (keys: readonly string[]): void => {
	const problems = keys.flatMap((key, index) => {
		const problem = findKeyProblem(key.trim(), index + 1);

		return problem === undefined ? [] : [problem];
	});

	if (problems.length > 0) {
		throw new OperationError('operations.user.invalid-keys', { problems });
	}
};

// the keys are checked by `assertAuthorizedKeys` first
export const renderAuthorizedKeys = (keys: readonly string[]): string => keys.map((key) => `${key.trim()}\n`).join('');
