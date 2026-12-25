export const SETTLE_QUIET_MS = 300;
export const SETTLE_MAX_MS = 2000;
/** After something whose end nobody tells: a server's answer takes longer than a screen takes to draw. */
export const UNTOLD_QUIET_MS = 1000;
export const UNTOLD_MAX_MS = 3000;
/** For a page that says that it is still working. */
export const BUSY_MAX_MS = 8000;

export interface SettleOptions {
	/** How long the document must not change. */
	quietMs?: number;
	/** The most it waits for that: some pages never stand still. */
	maxMs?: number;
	/** The most it waits while `isBusy`. */
	busyMs?: number;
	isBusy?: () => boolean;
	signal?: AbortSignal;
	ignore?: (node: Node) => boolean;
}

/** Resolves when the document has not changed for `quietMs` and is not busy, or as soon as `signal` aborts. */
export function waitForSettle(doc: Document, options: SettleOptions = {}): Promise<void> {
	const {quietMs = SETTLE_QUIET_MS, maxMs = SETTLE_MAX_MS, busyMs = 0, isBusy = () => false, signal, ignore} = options;
	return new Promise((resolve) => {
		if (signal?.aborted || maxMs <= 0) {
			resolve();
			return;
		}
		let quiet: ReturnType<typeof setTimeout>;
		let late = false;
		const finish = () => {
			clearTimeout(quiet);
			clearTimeout(limit);
			clearTimeout(last);
			observer.disconnect();
			signal?.removeEventListener("abort", finish);
			resolve();
		};
		// The end of a busy part is a change too: that one starts the wait again.
		const rest = () => {
			if (!isBusy()) finish();
		};
		const observer = new MutationObserver((records) => {
			if (ignore && records.every((entry) => ignore(entry.target))) return;
			clearTimeout(quiet);
			quiet = setTimeout(rest, late ? Math.min(quietMs, SETTLE_QUIET_MS) : quietMs);
		});
		const limit = setTimeout(() => {
			late = true;
			rest();
		}, maxMs);
		const last = setTimeout(finish, Math.max(maxMs, busyMs));
		quiet = setTimeout(rest, quietMs);
		observer.observe(doc, {childList: true, subtree: true, attributes: true, characterData: true});
		signal?.addEventListener("abort", finish);
	});
}
