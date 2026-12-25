/**
 * An action can load a whole new page: a plain link, a form of a classic site. The chat goes with the old page, so the new
 * one has to be able to say which request brought it here. The note stays in this tab, and holds an id and nothing else.
 */
import {PAGE_TOKEN_PATTERN} from "./protocol.js";
import {randomToken} from "./tab.js";

const KEY = "autotalk-page-left";
/** A page that takes longer than this to come was not brought by that request any more. */
const FRESH_MS = 60_000;
const thisDocument = randomToken();

function read(): {requestId: string; from: string; at: number} | null {
	try {
		const note: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
		if (!note || typeof note !== "object") return null;
		const {requestId, from, at} = note as Record<string, unknown>;
		return typeof requestId === "string" && PAGE_TOKEN_PATTERN.test(requestId) && typeof from === "string" && typeof at === "number" ? {requestId, from, at} : null;
	} catch {
		return null;
	}
}
function write(note: object | null): void {
	try {
		if (note) sessionStorage.setItem(KEY, JSON.stringify(note));
		else sessionStorage.removeItem(KEY);
	} catch {
		// Storage is blocked: such a request ends as unknown.
	}
}

/** The request that loaded this very page, if one did. Asked once, when the page starts. */
export function broughtBy(): string | null {
	const note = read();
	if (!note || note.from === thisDocument) return null;
	write(null);
	const age = Date.now() - note.at;
	return age >= 0 && age <= FRESH_MS ? note.requestId : null;
}

export interface Leaving {
	/** Whether the browser began to leave this page since. */
	started: () => boolean;
	/** Resolves when the page didn't go after all: `ms` passed, or `signal` aborted. When it goes, never. */
	stays: (ms: number, signal: AbortSignal) => Promise<void>;
	/** The page stayed: the note goes. */
	end: () => void;
}

/** Notes that `requestId` is about to run, and watches whether it makes the browser leave. */
export function watchLeaving(requestId: string): Leaving {
	write({requestId, from: thisDocument, at: Date.now()});
	let leaves = false;
	const onLeave = () => {
		leaves = true;
	};
	window.addEventListener("beforeunload", onLeave);
	return {
		started: () => leaves,
		stays: (ms, signal) => new Promise((resolve) => {
			const timer = setTimeout(resolve, ms);
			signal.addEventListener("abort", () => {
				clearTimeout(timer);
				resolve();
			}, {once: true});
		}),
		end: () => {
			window.removeEventListener("beforeunload", onLeave);
			if (read()?.from === thisDocument) write(null);
		},
	};
}
