export const SecretMask = '***';

// Shorter values would mask too many unrelated matches in the output.
export const MinMaskedSecretLength = 4;

export interface SecretMasker {
	// `false` — the value is too short to be masked
	register: (value: string) => boolean;
	// the value is a registered secret or contains one
	containsSecret: (value: string) => boolean;
	mask: (text: string) => string;
	maskDeep: <Value>(value: Value) => Value;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
	if (typeof value !== 'object' || value === null) {
		return false;
	}

	const prototype: unknown = Object.getPrototypeOf(value);

	return prototype === Object.prototype || prototype === null;
};

export const createSecretMasker = (): SecretMasker => {
	const secrets = new Set<string>();
	let secretsLongestFirst: string[] = [];

	const register = (value: string): boolean => {
		if (value.length < MinMaskedSecretLength) {
			return false;
		}

		// the text of a command quotes a value with `'` as `it'\''s`, and bash may echo a line of the script on an error
		const forms = value.includes(`'`) ? [value, value.replaceAll(`'`, `'\\''`)] : [value];
		// output arrives line by line, so each line of a multi-line secret must be masked on its own
		const lines = forms.flatMap((form) => form.split(/\r?\n/)).filter((line) => line.length >= MinMaskedSecretLength);

		[...forms, ...lines].forEach((secret) => secrets.add(secret));
		secretsLongestFirst = [...secrets].sort((left, right) => right.length - left.length);

		return true;
	};

	const mask = (text: string): string => (
		secretsLongestFirst.reduce((masked, secret) => masked.split(secret).join(SecretMask), text)
	);

	const maskUnknown = (value: unknown): unknown => {
		if (typeof value === 'string') {
			return mask(value);
		}

		if (Array.isArray(value)) {
			return value.map(maskUnknown);
		}

		if (isPlainObject(value)) {
			return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, maskUnknown(item)]));
		}

		return value;
	};

	const maskDeep = <Value>(value: Value): Value => (secrets.size === 0 ? value : maskUnknown(value) as Value);

	const containsSecret = (value: string): boolean => secretsLongestFirst.some((secret) => value.includes(secret));

	return { register, containsSecret, mask, maskDeep };
};
