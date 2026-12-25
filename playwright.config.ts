import {defineConfig} from "@playwright/test";

/** What only a real browser can tell: what is drawn, what is on screen, and how components take a press. No server: see browser/harness.ts. */
export default defineConfig({
	testDir: "browser",
	testMatch: "*.spec.ts",
	workers: 2,
	fullyParallel: true,
	// The first test of each worker waits for the SDK to be bundled.
	timeout: 60_000,
	reporter: [["list"]],
	use: {browserName: "chromium", viewport: {width: 1280, height: 800}},
});
