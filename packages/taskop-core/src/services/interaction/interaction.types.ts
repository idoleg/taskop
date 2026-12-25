import type { TaskopText } from 'taskop-shell/errors';

export interface InteractionContext {
	readonly hostName?: string;
	readonly taskId?: string;
	readonly reason?: string;
}

// A question of user code is a string as is; the core and libraries ask coded texts, which the client renders.
interface InteractionRequestBase {
	readonly message: TaskopText;
	readonly context: InteractionContext;
	// shown by `nonInteractive` instead of asking: which flag or variable replaces the answer
	readonly nonInteractiveHint?: TaskopText;
	/**
	 * Withdraws the question: `ctx.signal` for `ask`, the signal of the run for the core's own. An aborted request is
	 * not shown, an open prompt closes; both reject with the reason of the signal. A frontend may ignore it.
	 */
	readonly signal?: AbortSignal;
}

export type ConfirmRequest = InteractionRequestBase;

export interface SelectOption<Value extends string> {
	readonly value: Value;
	readonly label: TaskopText;
	readonly hint?: TaskopText;
}

export interface SelectRequest<Value extends string> extends InteractionRequestBase {
	readonly options: readonly SelectOption<Value>[];
	// erased from the terminal once answered: a step of a navigation, not a decision to keep in the scrollback
	readonly transient?: boolean;
}

export interface MultiselectRequest<Value extends string> extends SelectRequest<Value> {
	readonly initialValues?: readonly Value[];
	// at least one value must be chosen
	readonly required?: boolean;
}

export type PasswordRequest = InteractionRequestBase;

export interface TextRequest extends InteractionRequestBase {
	readonly placeholder?: string;
	readonly initialValue?: string;
	// an error message for an unacceptable answer, `undefined` to accept it; the question is then asked again
	readonly validate?: (value: string) => string | undefined;
}

export interface ShownValue {
	readonly label: TaskopText;
	readonly value: string;
	// goes only to the terminal: the event of `log.values` has it masked
	readonly secret: boolean;
}

// Values to copy, e.g. a generated key pair: shown as a block under `message`, every value on a line of its own.
export interface ValuesRequest extends InteractionRequestBase {
	readonly values: readonly ShownValue[];
}

// `PasswordRequest` is not listed: it is the same type as `ConfirmRequest`
export type InteractionRequest
	= | ConfirmRequest
		| MultiselectRequest<string>
		| SelectRequest<string>
		| TextRequest
		| ValuesRequest;

export interface Interaction {
	readonly isInteractive: boolean;
	confirm: (request: ConfirmRequest) => Promise<boolean>;
	select: <Value extends string>(request: SelectRequest<Value>) => Promise<Value>;
	multiselect: <Value extends string>(request: MultiselectRequest<Value>) => Promise<Value[]>;
	password: (request: PasswordRequest) => Promise<string>;
	text: (request: TextRequest) => Promise<string>;
	// shows values to the user, secret ones among them: not a question, nothing is answered
	showValues: (request: ValuesRequest) => Promise<void>;
}
