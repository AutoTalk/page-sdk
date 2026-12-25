/** How much the agent may do without a question. The page's code says it; the chat, its company and the person can only want more of them. */
import {PAGE_ASKS, type PageAsks} from "./protocol.js";

export const ASKS_DEFAULT: PageAsks = "important";

export function strictest(first: PageAsks, ...more: readonly PageAsks[]): PageAsks {
	return PAGE_ASKS[Math.max(...[first, ...more].map((ask) => PAGE_ASKS.indexOf(ask)))]!;
}

/** Its word now. A function of the page that fails says nothing, and so asks most. */
export function askNow(ask: PageAsks | (() => PageAsks | undefined) | undefined, warn: (key: string, text: string) => void): PageAsks | undefined {
	try {
		return readAsks(typeof ask === "function" ? ask() : ask);
	} catch (error) {
		warn("ask-failed", `The function given as \`ask\` failed, so everything there asks first: ${String(error)}`);
		return "always";
	}
}

/** What the host's code gave. JavaScript can give anything: what is none of the three asks most. */
export function readAsks(value: unknown): PageAsks | undefined {
	return value === undefined ? undefined : PAGE_ASKS.find((ask) => ask === value) ?? "always";
}
