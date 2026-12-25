import {test as base, type Frame, type Page} from "@playwright/test";
import {build} from "vite";
import type {PageRequestMessage, PageResultMessage, PageSnapshot} from "../src/protocol.js";

export {expect} from "@playwright/test";

export const SITE = "https://shop.test";

async function bundle(entry: string): Promise<string> {
	const made = await build({
		configFile: false, logLevel: "error", define: {"process.env.NODE_ENV": "\"production\""},
		build: {write: false, minify: false, lib: {entry: decodeURIComponent(new URL(entry, import.meta.url).pathname), formats: ["iife"], name: "Fixture"}},
	});
	const output = (Array.isArray(made) ? made[0] : made) as {output: Array<{type: string; code?: string}>};
	return output.output.find((file) => file.type === "chunk")!.code!;
}

/** The chat's side: what the tests call to ask the page something. */
const CHAT = `<script>
	const waiting = new Map();
	window.heard = [];
	addEventListener("message", ({data}) => {
		heard.push(data);
		if (data?.type !== "pageResult") return;
		// Heard by a test even while the page is being replaced.
		console.debug("answered " + data.requestId);
		waiting.get(data.requestId)?.(data);
	});
	window.ask = (request, requestId = "r_" + Math.random().toString(36).slice(2)) => new Promise((resolve) => {
		waiting.set(requestId, resolve);
		parent.postMessage({type: "pageRequest", v: 1, automatic: true, deadlineAt: Date.now() + 15000, ...request, requestId}, "*");
	});
	window.say = (message) => parent.postMessage({v: 1, ...message}, "*");
	say({type: "widgetReady"});
</script>`;

/** Whatever a chat could send: wrong ones too. */
export type Ask = Partial<Record<keyof PageRequestMessage | "target", unknown>> & {op: string};

export class Shop {
	constructor(readonly page: Page) {}

	private get chat(): Frame {
		return this.page.frame("chat")!;
	}
	ask(request: Ask, requestId?: string): Promise<PageResultMessage> {
		return this.chat.evaluate(([asked, id]) => (window as unknown as {ask: (request: unknown, id?: string) => Promise<PageResultMessage>}).ask(asked, id), [request, requestId] as const);
	}
	say(message: object): Promise<void> {
		return this.chat.evaluate((said) => (window as unknown as {say: (message: unknown) => void}).say(said), message);
	}
	async look(args: object = {}): Promise<PageSnapshot> {
		const {snapshot, error, reason} = await this.ask({op: "snapshot", args});
		if (!snapshot) throw new Error(`no snapshot: ${error} ${reason}`);
		return snapshot;
	}
	/** Reads the page, then uses the thing of that name on the line that holds `on`. */
	async use(label: string, args: object, {on = "", more = {}}: {on?: string; more?: object} = {}): Promise<PageResultMessage> {
		const snapshot = await this.look();
		return this.ask({op: "act", target: idOf(snapshot, label, on), snapshotId: snapshot.snapshotId, args, ...more});
	}
}

/** The page as a person would write it down: a line for each, with what can be used in brackets. */
export function written(snapshot: PageSnapshot, lines = snapshot.page?.lines ?? []): string[] {
	const names = new Map([...snapshot.elements.map((element) => [element.id, element.label || "?"] as const), ...snapshot.regions.map((region) => [region.id, `= ${region.label}`] as const)]);
	return lines.map((line) => line.map((piece) => typeof piece === "string" ? piece : `[${names.get(piece.id)}]`).join(" "));
}
export function idOf(snapshot: PageSnapshot, label: string, on = ""): string {
	const lines = [...snapshot.page?.menu ?? [], ...snapshot.page?.lines ?? []];
	const said = written(snapshot, lines);
	const labels = new Map(snapshot.elements.map((element) => [element.id, element.label]));
	for (const [i, line] of lines.entries()) {
		if (!said[i]!.includes(on)) continue;
		for (const piece of line) if (typeof piece !== "string" && labels.get(piece.id) === label) return piece.id;
	}
	throw new Error(`nothing called "${label}" on a line with "${on}" in:\n${said.join("\n")}`);
}
export function elementOf(snapshot: PageSnapshot, label: string, on = "") {
	const id = idOf(snapshot, label, on);
	return snapshot.elements.find((element) => element.id === id)!;
}

export interface Fixtures {
	/** Opens a site made of these pages. `options` is the code given to `createPageAgent`, as text. */
	open: (pages: string | Record<string, string>, options?: string, setup?: string) => Promise<Shop>;
}
interface Bundles {
	bundles: {sdk: string; radix: string};
}

export const test = base.extend<Fixtures, Bundles>({
	bundles: [async ({}, provide) => {
		const [sdk, radix] = await Promise.all([bundle("./entry.ts"), bundle("./radix.tsx")]);
		await provide({sdk, radix});
	}, {scope: "worker"}],
	open: async ({page, bundles}, provide) => {
		await provide(async (pages, options = "{}", setup = "") => {
			const site = typeof pages === "string" ? {"/": pages} : pages;
			await page.route(`${SITE}/**`, async (route) => {
				const {pathname} = new URL(route.request().url());
				if (pathname === "/chat") return route.fulfill({contentType: "text/html", body: CHAT});
				if (pathname === "/sdk.js") return route.fulfill({contentType: "text/javascript", body: bundles.sdk});
				if (pathname === "/radix.js") return route.fulfill({contentType: "text/javascript", body: bundles.radix});
				const body = site[pathname];
				if (body === undefined) return route.fulfill({status: 404, body: "no such page"});
				return route.fulfill({
					contentType: "text/html",
					body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shop</title></head><body>${body}<iframe id="chat" name="chat" title="Assistant" style="position:fixed;right:0;bottom:0;width:200px;height:200px"></iframe><script src="/sdk.js"></script><script>startPage(${options}); ${setup}; document.getElementById("chat").src = "/chat";</script></body></html>`,
				});
			});
			await page.goto(`${SITE}/`);
			await page.waitForFunction(() => (window.frames as unknown as Record<string, {heard?: Array<{type?: string}>}>).chat?.heard?.some((message) => message?.type === "pageCapabilities"));
			return new Shop(page);
		});
	},
});
