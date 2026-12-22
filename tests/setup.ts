import {afterEach, beforeEach, vi} from "vitest";
import {closePages, watchWindowListeners} from "./harness.js";

beforeEach(() => {
	if (typeof window === "undefined") return;
	vi.useFakeTimers();
	// Node's own channel would deliver outside the fake clock; tests/tab.test.ts brings its own.
	vi.stubGlobal("BroadcastChannel", undefined);
	watchWindowListeners();
});
afterEach(() => {
	if (typeof window === "undefined") return;
	closePages();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});
