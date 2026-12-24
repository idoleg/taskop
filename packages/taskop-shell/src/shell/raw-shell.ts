/** Ready shell code: everything in `text` is already quoted, a command template puts it in as it is. */
export class RawShell {
	readonly text: string;
	// `true` if the code contains a fragment made without escaping, which is marked in logs
	readonly unescaped: boolean;
	// fragments put in through an explicit bypass of the argument checks: the runtime checks of the text skip them
	readonly bypassed: readonly string[];
	// `true` if the code holds quoted values: inside quotes of another template they would stop being one argument
	readonly escapedValues: boolean;

	public constructor(text: string, unescaped: boolean, bypassed: readonly string[] = [], escapedValues = false) {
		this.text = text;
		this.unescaped = unescaped;
		this.bypassed = bypassed;
		this.escapedValues = escapedValues;
	}
}
