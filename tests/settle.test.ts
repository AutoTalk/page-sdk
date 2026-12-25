import {beforeEach, describe, expect, it, vi} from "vitest";
import {waitForSettle, type SettleOptions} from "../src/settle.js";

/** How long it took, in steps of 50 ms; null when it has not ended after ten seconds. */
async function took(options: SettleOptions, during: (ms: number) => void = () => {}): Promise<number | null> {
	let ended = false;
	void waitForSettle(document, options).then(() => { ended = true; });
	for (let ms = 0; ms <= 10_000; ms += 50) {
		await Promise.resolve();
		if (ended) return ms;
		during(ms);
		await vi.advanceTimersByTimeAsync(50);
	}
	return null;
}
const change = () => document.body.setAttribute("data-n", String(Math.random()));

describe("waiting until the page is still", () => {
	beforeEach(() => { document.body.innerHTML = "<p>x</p>"; });

	it("ends after the quiet time, counted from the last change", async () => {
		expect(await took({})).toBe(300);
		expect(await took({quietMs: 1000, maxMs: 3000})).toBe(1000);
		expect(await took({quietMs: 1000, maxMs: 3000}, (ms) => { if (ms === 800) change(); })).toBe(1800);
	});

	it("ends at its limit on a page that never stands still, busy or not", async () => {
		expect(await took({quietMs: 1000, maxMs: 3000}, (ms) => { if (ms % 200 === 0) change(); })).toBe(3000);
		expect(await took({quietMs: 1000, maxMs: 3000, busyMs: 8000, isBusy: () => true}, (ms) => { if (ms % 200 === 0) change(); })).toBe(8000);
		expect(await took({quietMs: 1000, maxMs: 3000, busyMs: 8000, isBusy: () => true})).toBe(8000);
	});

	it("goes on as soon as a busy page is not", async () => {
		let busy = true;
		const until = (end: number) => (ms: number) => {
			if (ms !== end) return;
			busy = false;
			change();
		};
		// Before its limit it is quiet for as long as ever; after it, a short while is enough.
		expect(await took({quietMs: 1000, maxMs: 3000, busyMs: 8000, isBusy: () => busy}, until(1500))).toBe(2500);
		busy = true;
		expect(await took({quietMs: 1000, maxMs: 3000, busyMs: 8000, isBusy: () => busy}, until(5000))).toBe(5300);
	});

	it("ends at once when it is told to", async () => {
		const stop = new AbortController();
		expect(await took({signal: stop.signal, busyMs: 8000, isBusy: () => true}, (ms) => { if (ms === 100) stop.abort(); })).toBe(150);
	});
});
