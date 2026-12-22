/** Tells the developer, once per problem. `key` keeps a re-render from repeating it. */
export type Warn = (key: string, message: string) => void;

declare const process: {env: {NODE_ENV?: string}} | undefined;

export function isDevelopment(): boolean {
	try {
		// Written out in full: bundlers replace exactly this expression.
		return process!.env.NODE_ENV !== "production";
	} catch {
		return false;
	}
}

export function createWarn(enabled: boolean): Warn {
	const said = new Set<string>();
	return (key, message) => {
		if (!enabled || said.has(key)) return;
		said.add(key);
		console.warn(`[page-sdk] ${message}`);
	};
}
