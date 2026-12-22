export const SETTLE_QUIET_MS = 300;
export const SETTLE_MAX_MS = 2000;

/** Resolves when the document has not changed for 300 ms, after `maxMs` at most, or as soon as `signal` aborts. */
export function waitForSettle(doc: Document, options: {maxMs?: number; signal?: AbortSignal; ignore?: (node: Node) => boolean} = {}): Promise<void> {
	const {maxMs = SETTLE_MAX_MS, signal, ignore} = options;
	return new Promise((resolve) => {
		if (signal?.aborted || maxMs <= 0) {
			resolve();
			return;
		}
		let quiet: ReturnType<typeof setTimeout>;
		const finish = () => {
			clearTimeout(quiet);
			clearTimeout(limit);
			observer.disconnect();
			signal?.removeEventListener("abort", finish);
			resolve();
		};
		const observer = new MutationObserver((records) => {
			if (ignore && records.every((entry) => ignore(entry.target))) return;
			clearTimeout(quiet);
			quiet = setTimeout(finish, SETTLE_QUIET_MS);
		});
		const limit = setTimeout(finish, maxMs);
		quiet = setTimeout(finish, SETTLE_QUIET_MS);
		observer.observe(doc, {childList: true, subtree: true, attributes: true, characterData: true});
		signal?.addEventListener("abort", finish);
	});
}
