// Declared once with `.template()`: its references are preloaded and checked together with the keys.
export interface OnePasswordTemplate {
	readonly path: string;
	readonly references: readonly string[];
}
