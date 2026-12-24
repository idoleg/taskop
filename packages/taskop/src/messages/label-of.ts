/**
 * The label of a value of a union. A value the catalog doesn't know yet — from a newer core or operations — is shown as it is,
 * not as `undefined`.
 */
export const labelOf = <Value extends string>(labels: Readonly<Record<Value, string>>, value: Value): string => {
	if (!Object.hasOwn(labels, value)) {
		return value;
	}

	return labels[value];
};
