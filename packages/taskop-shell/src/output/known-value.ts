/**
 * The value if it is one of `known`, `'unknown'` otherwise. For the states a program prints (`ActiveState` of systemd,
 * `State.Status` of docker): a newer version may add a value, which fails no task but matches no comparison either.
 */
export const knownValue = <const Value extends string>(value: string, known: readonly Value[]): Value | 'unknown' => (
	(known as readonly string[]).includes(value) ? value as Value : 'unknown'
);
