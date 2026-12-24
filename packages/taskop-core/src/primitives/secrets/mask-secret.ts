import { brandSecretValue } from '../../execution/index.ts';
import { MinMaskedSecretLength } from '../../services/index.ts';

import type { AnyContext, RunServices } from '../../context/index.ts';
import type { SecretValue } from '../../execution/index.ts';
import type { CoreText } from '../../shared/index.ts';
import { definePrimitiveFunction } from '../define-primitive.ts';

// The only way to get a `SecretValue`: from now on the value is replaced with `***` in every event and error.
export const maskSecret = definePrimitiveFunction((_ctx: AnyContext, { masker, events }: RunServices, value: string): SecretValue => {
	if (!masker.register(value)) {
		events.emit({
			type: 'log',
			level: 'warn',
			message: { code: 'core.log.short-secret', params: { minLength: MinMaskedSecretLength } } satisfies CoreText,
		});
	}

	return brandSecretValue(value);
});
