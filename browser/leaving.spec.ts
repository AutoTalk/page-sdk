/** A site without a router: every link and every form loads a page, and the chat with it. */
import type {PageResultMessage} from "../src/protocol.js";
import {expect, idOf, test, written, type Shop} from "./harness.js";

const menu = `<nav><a href="/">Home</a><a href="/orders">Orders</a></nav>`;
const site = {
	"/": `${menu}<main><h1>Home</h1></main>`,
	"/orders": `${menu}<main><h1>Orders</h1><p>3 open orders</p></main>`,
};

/** Asks without waiting: the page that was asked goes away before it could answer. */
function begin(shop: Shop, request: object, requestId: string): Promise<void> {
	return shop.page.frame("chat")!.evaluate(([asked, id]) => {
		void (window as unknown as {ask: (request: unknown, id: string) => Promise<unknown>}).ask(asked, id);
	}, [request, requestId] as const);
}
async function chatIsBack(shop: Shop, path: string): Promise<void> {
	await shop.page.waitForURL(`**${path}`);
	await shop.page.waitForFunction(() => (window.frames as unknown as Record<string, {heard?: Array<{type?: string}>}>).chat?.heard?.some((message) => message?.type === "pageCapabilities"));
}
const after = (shop: Shop, requestId: string): Promise<PageResultMessage> => shop.ask({op: "snapshot", args: {after: requestId}});

test("a link that loads a new page is answered by the new page", async ({open}) => {
	const shop = await open(site);
	const home = await shop.look();
	await begin(shop, {op: "act", target: idOf(home, "Orders"), snapshotId: home.snapshotId, args: {op: "open"}}, "r_open");
	await chatIsBack(shop, "/orders");
	const answer = await after(shop, "r_open");
	expect(answer).toMatchObject({ok: true, route: "/orders"});
	expect(written(answer.snapshot!)).toEqual(["# Orders", "3 open orders"]);
	// The note is used up, and says nothing about any other request.
	expect(await shop.page.evaluate(() => sessionStorage.getItem("autotalk-page-left"))).toBeNull();
	expect(await after(shop, "r_other")).toMatchObject({ok: false, error: "unknown_outcome"});
});

test("a page the person opened by themselves answers for nobody", async ({open}) => {
	const shop = await open(site);
	const home = await shop.look();
	await shop.page.evaluate(() => document.addEventListener("click", (event) => event.preventDefault()));
	// The page's own router took the click: nothing loads, and the page answers itself.
	expect(await shop.ask({op: "act", target: idOf(home, "Orders"), snapshotId: home.snapshotId, args: {op: "open"}}, "r_stay")).toMatchObject({ok: true, route: "/"});
	expect(await shop.page.evaluate(() => sessionStorage.getItem("autotalk-page-left"))).toBeNull();
	await shop.page.goto("https://shop.test/orders");
	await chatIsBack(shop, "/orders");
	expect(await after(shop, "r_stay")).toMatchObject({ok: false, error: "unknown_outcome"});
});

test("a slow page is waited for, not taken for one that stayed", async ({open, page}) => {
	const shop = await open(site);
	await page.route("**/orders", async (route) => {
		await new Promise((resolve) => setTimeout(resolve, 3500));
		await route.fallback();
	});
	const answered: string[] = [];
	page.on("console", (message) => answered.push(message.text()));
	const home = await shop.look();
	await begin(shop, {op: "act", target: idOf(home, "Orders"), snapshotId: home.snapshotId, args: {op: "open"}}, "r_slow");
	await chatIsBack(shop, "/orders");
	// The old page was there for more than three seconds, long after it had gone quiet, and said nothing.
	expect(answered).not.toContain("answered r_slow");
	expect(await after(shop, "r_slow")).toMatchObject({ok: true, route: "/orders"});
});

test("a route the page declares may load a page too", async ({open}) => {
	const shop = await open(site, "{}", `agent.registerRoute("orders", {label: "Orders", navigate: () => { location.href = "/orders"; }})`);
	await begin(shop, {op: "navigate", target: "orders", args: {}}, "r_route");
	await chatIsBack(shop, "/orders");
	expect(await after(shop, "r_route")).toMatchObject({ok: true, route: "/orders"});
});

test("links that leave the site are read, and never followed", async ({open}) => {
	const shop = await open(`<main>
		<a href="https://other.test/">Other site</a><a href="/file.pdf" download>File</a><a href="/orders" target="_blank">New window</a><a href="mailto:a@shop.test">Write to us</a>
		<a href="/orders">Orders</a>
	</main>`);
	const snapshot = await shop.look();
	const ops = Object.fromEntries(snapshot.elements.map((element) => [element.label, element.ops]));
	expect(ops).toEqual({"Other site": [], "File": [], "New window": [], "Write to us": [], "Orders": ["open"]});
	const answer = await shop.ask({op: "act", target: idOf(snapshot, "Other site"), snapshotId: snapshot.snapshotId, args: {op: "open"}});
	expect(answer).toMatchObject({ok: false, error: "op_not_allowed"});
	expect(shop.page.url()).toBe("https://shop.test/");
});

test("a page that loads anew by itself says nothing of what was refused before", async ({open}) => {
	const shop = await open(`<main><h1>Orders</h1><button type="button" disabled>Refund</button></main>`);
	const snapshot = await shop.look();
	await shop.page.evaluate(() => { setTimeout(() => location.reload(), 150); });
	await begin(shop, {op: "act", target: idOf(snapshot, "Refund"), snapshotId: snapshot.snapshotId, args: {op: "click", confirmed: true}}, "r_refused");
	await shop.page.waitForTimeout(600);
	await chatIsBack(shop, "/");
	expect(await after(shop, "r_refused")).toMatchObject({ok: false, error: "unknown_outcome"});
});
