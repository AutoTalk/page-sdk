import {beforeEach, describe, expect, it, vi} from "vitest";
import {openTabIdentity} from "../src/tab.js";
import {flush} from "./harness.js";

/** Delivers to every other open channel, as tabs of one browser do. */
class FakeChannel {
	static open = new Set<FakeChannel>();
	onmessage: ((event: {data: unknown}) => void) | null = null;
	constructor() {
		FakeChannel.open.add(this);
	}
	postMessage(data: unknown) {
		for (const other of FakeChannel.open) if (other !== this) setTimeout(() => other.onmessage?.({data}), 1);
	}
	close() {
		FakeChannel.open.delete(this);
	}
}

describe("tab id", () => {
	beforeEach(() => {
		FakeChannel.open.clear();
		vi.stubGlobal("BroadcastChannel", FakeChannel);
	});

	it("is random, and survives a reload", async () => {
		const first = openTabIdentity(() => {}, "page-1");
		await flush(200);
		const {id} = first;
		expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/);
		first.stop();
		const changed = vi.fn();
		const again = openTabIdentity(changed, "page-2");
		await flush(200);
		expect(again.id).toBe(id);
		expect(changed).not.toHaveBeenCalled();
		sessionStorage.clear();
		expect(openTabIdentity(() => {}, "page-3").id).not.toBe(id);
	});

	it("is made anew by a duplicated tab, before it is told to anyone; the first tab keeps its own", async () => {
		const kept = vi.fn();
		const first = openTabIdentity(kept, "page-1");
		await flush(200);
		const {id} = first;
		// The duplicate starts with a copy of the first tab's sessionStorage.
		const changed = vi.fn();
		const copy = openTabIdentity(changed, "page-2");
		expect(copy.id).toBe(id);
		let ready = false;
		void copy.ready.then(() => {
			ready = true;
		});
		await flush(50);
		expect(ready).toBe(false);
		expect(copy.id).not.toBe(id);
		expect(changed).toHaveBeenCalledWith(copy.id);
		expect(sessionStorage.getItem("autotalk-page-tab")).toBe(copy.id);
		await flush(100);
		expect(ready).toBe(true);
		expect(first.id).toBe(id);
		expect(kept).not.toHaveBeenCalled();
	});

	it("is shared by two agents of one page", async () => {
		const first = openTabIdentity(() => {}, "page-1");
		const second = openTabIdentity(() => {}, "page-1");
		await flush(200);
		expect(second.id).toBe(first.id);
	});

	it("works without storage", () => {
		vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
			throw new Error("blocked");
		});
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new Error("blocked");
		});
		expect(openTabIdentity(() => {}).id).toMatch(/^[A-Za-z0-9_-]{22}$/);
	});
});
