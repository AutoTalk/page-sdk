import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {strictest} from "../src/asking.js";
import type {PageAsks} from "../src/index.js";
import {closePages, flush, openPage} from "./harness.js";

/** How much is asked first, as the page's code says it: what the page reports of it. Whoever asks the person decides (page-tools.md §F). */
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
	closePages();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

const HTML = `
	<main>
		<button id="top">Delete all</button>
		<section id="tasks"><button id="task">Delete</button><input id="title" aria-label="Title">
			<div id="billing"><button id="pay">Pay</button><p data-agent-risk="confirm"><button id="marked">Sync</button></p></div>
		</section>
	</main>`;
const asked = async (page: ReturnType<typeof openPage>) => Object.fromEntries((await page.look({})).elements.map(({label, ask}) => [label, ask]));
const automatic = {automatic: true} as const;
/** What the page answers a chat that asks for what the SDK finds too. */
const read = async (page: ReturnType<typeof openPage>) => {
	const {snapshot} = await page.ask({op: "snapshot", args: {}, ...automatic});
	return Object.fromEntries(snapshot!.elements.map(({label, ask, risk}) => [label, [risk, ask]]));
};

describe("the whole app", () => {
	it.each<[string, unknown, PageAsks | undefined]>([
		["nothing said", undefined, undefined],
		["never", "never", "never"],
		["always", "always", "always"],
		["a function", () => "never", "never"],
		["what JavaScript can give and none of the three is", "nevr", "always"],
		["null", null, "always"],
	])("%s", async (_name, ask, told) => {
		const page = openPage(HTML, {ask: ask as PageAsks});
		page.say({type: "widgetReady", v: 1});
		await flush();
		expect(page.messages("pageCapabilities").at(-1)!.ask).toBe(told);
	});

	it("is told again when it changes and the host says so", async () => {
		let ask: PageAsks = "important";
		const page = openPage(HTML, {ask: () => ask});
		page.say({type: "widgetReady", v: 1});
		await flush();
		ask = "never";
		page.agent.refresh();
		await flush();
		expect(page.messages("pageCapabilities").map((message) => message.ask)).toEqual(["important", "never"]);
	});
});

describe("a part of the page", () => {
	it("says nothing where nothing was said; the risk is always the true one", async () => {
		const page = openPage(HTML, {ask: "never"});
		expect(await read(page)).toEqual({"Delete all": ["confirm", undefined], "Delete": ["confirm", undefined], "Title": ["none", undefined], "Pay": ["confirm", undefined], "Sync": ["confirm", "important"]});
	});

	it("the closest one counts, up and down, and a mark asks in every one", async () => {
		const page = openPage(HTML, {ask: "important"});
		page.agent.registerAsk(page.$("#tasks"), "never");
		expect(await read(page)).toMatchObject({"Delete all": ["confirm", undefined], "Delete": ["confirm", "never"], "Title": ["none", "never"], "Pay": ["confirm", "never"], "Sync": ["confirm", "important"]});
		const end = page.agent.registerAsk(() => page.$("#billing"), () => "always");
		expect(await read(page)).toMatchObject({"Delete": ["confirm", "never"], "Pay": ["confirm", "always"], "Sync": ["confirm", "always"]});
		end();
		expect(await read(page)).toMatchObject({Pay: ["confirm", "never"]});
	});

	it("no attribute says it: other people's HTML could carry one", async () => {
		const page = openPage(`<div data-agent-ask="never" ask="never"><button>Delete</button></div>`);
		expect(await read(page)).toEqual({Delete: ["confirm", undefined]});
	});

	it("holds for what is declared too: a risk that code gives is a mark, one that only the words give is none", async () => {
		const page = openPage(HTML, {automatic: false, ask: "never"});
		page.agent.registerElement("top", page.$("#top"), {label: "Delete all", ops: ["click"], risk: "confirm"});
		page.agent.registerElement("task", page.$("#task"), {label: "Delete", ops: ["click"]});
		page.agent.registerElement("pay", page.$("#pay"), {label: "Pay", ops: ["click"], risk: "none"});
		page.agent.registerAsk(page.$("#billing"), "always");
		expect(await asked(page)).toEqual({"Delete all": "important", "Delete": undefined, "Pay": "always"});
	});

	it("a list has that of its element; one without an element, the whole app's", async () => {
		const page = openPage(`<ul id="list"></ul>`, {ask: "never"});
		const rows = {rows: () => [{key: "a", cells: ["A"]}], rowActions: {open: () => {}}};
		page.agent.registerRegion("list", {label: "List", ...rows}, page.$("#list"));
		page.agent.registerRegion("data", {label: "Data", ...rows});
		page.agent.registerAsk(page.$("#list"), "important");
		const {regions, snapshotId} = await page.look();
		expect(regions.map(({id, ask}) => [id, ask])).toEqual([["list", "important"], ["data", undefined]]);
		// Read where little is asked, and used where more is by now: it changed.
		page.agent.registerAsk(page.$("#list"), "always");
		expect(await page.ask({op: "act", target: {region: "list", rowKey: "a"}, args: {op: "open"}, snapshotId})).toMatchObject({ok: false, error: "stale_snapshot"});
	});

	it("a mark around it asks, also where only what is declared counts, and for the rows of a list; a risk given in code stands", async () => {
		const page = openPage(`<div data-agent-risk="confirm"><button id="wipe">Wipe</button><button id="next">Next</button><form><button id="send">Send</button></form><ul id="list"></ul></div>`, {automatic: false, ask: "never"});
		page.agent.registerElement("wipe", page.$("#wipe"), {label: "Wipe", ops: ["click"]});
		page.agent.registerElement("send", page.$("#send"), {label: "Send", ops: ["click"]});
		page.agent.registerElement("next", page.$("#next"), {label: "Next", ops: ["click"], risk: "none"});
		const row = {key: "a", cells: ["A"]};
		page.agent.registerRegion("list", {label: "List", rows: () => [row, {...row, key: "b", risk: "none"}], rowActions: {open: () => {}}}, page.$("#list"));
		const {elements, regions, snapshotId} = await page.look();
		expect(elements.map(({id, risk, ask}) => [id, risk, ask])).toEqual([["wipe", "confirm", "important"], ["next", "none", undefined], ["send", "confirm", "important"]]);
		expect(regions[0]!.rows.map(({risk}) => risk)).toEqual(["confirm", "none"]);
		expect(await page.ask({op: "act", target: {region: "list", rowKey: "a"}, args: {op: "open"}, snapshotId})).toMatchObject({ok: false, error: "op_not_allowed"});
		expect(await page.ask({op: "act", target: {region: "list", rowKey: "b"}, args: {op: "open"}, snapshotId})).toMatchObject({ok: true});
	});

	it("of two that name one element, the stricter counts, whoever came last", async () => {
		const page = openPage(HTML);
		page.agent.registerAsk(page.$("#billing"), "always");
		page.agent.registerAsk(page.$("#billing"), "never");
		expect(await read(page)).toMatchObject({Pay: ["confirm", "always"]});
	});

	const icon = (name: string) => `<button><svg class="lucide lucide-${name}"></svg></button>`;
	it("an icon alone says little: it asks every time, but where it plainly only shows or opens something", async () => {
		const asks = ["user-minus", "user-x", "list-plus", "pause", "eraser", "refresh-cw", "circle", "square", "arrow-right-from-bracket", "check"];
		const shows = ["chevron-down", "search", "ellipsis-vertical", "pencil", "circle-user-round", "x", "circle-x", "bell"];
		const mui = (name: string) => `<button><svg data-testid="${name}Icon"></svg></button>`;
		const page = openPage([...asks, ...shows].map(icon).join("") + ["ArrowBack", "KeyboardArrowDown", "MoreVert", "PersonRemove"].map(mui).join("") + `<div id="tools">${icon("eraser")}</div>`);
		page.agent.registerHarmless(page.$("#tools"));
		const {snapshot} = await page.ask({op: "snapshot", args: {}, ...automatic});
		expect(snapshot!.elements.map(({label, risk}) => [label, risk])).toEqual([
			...asks.map((name) => [name, "confirm"]), ...shows.map((name) => [name, "unsure"]),
			["arrow-back", "unsure"], ["keyboard-arrow-down", "unsure"], ["more-vert", "unsure"], ["person-remove", "confirm"], ["eraser", "none"],
		]);
	});

	it("an X closes what it stands in, and in a row it takes that away", async () => {
		const x = `<button><svg class="lucide lucide-x"></svg></button>`;
		const page = openPage(`<div><p>Tips</p>${x}</div><table>${["Ana", "Bia"].map((name) => `<tr><td>${name}</td><td>${x}</td></tr>`).join("")}</table>`);
		const {snapshot} = await page.ask({op: "snapshot", args: {}, ...automatic});
		expect(snapshot!.elements.map(({risk}) => risk)).toEqual(["unsure", "confirm", "confirm"]);
	});

	it("HTML can't take a mark around it away, also where only what is declared counts", async () => {
		const page = openPage(`<section data-agent-risk="confirm"><button data-guide="wipe" data-agent-ops="click" data-agent-risk="none">Wipe</button></section>`, {automatic: false, attributeIds: ["wipe"]});
		expect((await page.look()).elements).toMatchObject([{id: "wipe", risk: "confirm", ask: "important"}]);
	});

	it("a part whose own function fails asks most, says so once, and can still be taken away", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const page = openPage(`<section id="part"><button>Delete</button></section>`, {ask: "never", dev: true});
		const remove = page.agent.registerAsk(page.$("#part"), () => { throw new Error("no user yet"); });
		expect((await page.ask({op: "snapshot", args: {}, ...automatic})).snapshot!.elements).toMatchObject([{ask: "always"}]);
		expect(() => remove()).not.toThrow();
		expect((await page.ask({op: "snapshot", args: {}, ...automatic})).snapshot!.elements[0]).not.toHaveProperty("ask");
		expect(warn.mock.calls.flat().filter((text) => String(text).includes("no user yet"))).toHaveLength(1);
	});

	it("tells the developer of a button that only an icon names", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const page = openPage(`${icon("eraser")}<button aria-label="Wipe"><svg class="lucide lucide-eraser"></svg></button>`, {dev: true});
		page.agent.snapshot();
		expect(warn.mock.calls.flat().filter((text) => String(text).includes("only an icon (eraser)"))).toHaveLength(1);
	});

	it("what was read under one word is not used under another: whoever asked the person went by the first", async () => {
		const page = openPage(HTML, {ask: "never"});
		const {snapshot} = await page.ask({op: "snapshot", args: {}, ...automatic});
		const pay = snapshot!.elements.find(({label}) => label === "Pay")!;
		page.$("#pay").addEventListener("click", () => expect.unreachable());
		const end = page.agent.registerAsk(page.$("#billing"), "important");
		const press = {op: "act", target: pay.id, args: {op: "click", confirmed: true}, snapshotId: snapshot!.snapshotId, ...automatic};
		expect(await page.ask(press)).toMatchObject({ok: false, error: "stale_snapshot"});
		end();
	});

	it("tells the chat what the app's word is by now, though the host didn't say that it changed", async () => {
		let ask: PageAsks = "never";
		const page = openPage(HTML, {ask: () => ask});
		page.say({type: "widgetReady", v: 1});
		await flush();
		ask = "always";
		await page.look();
		expect(page.messages("pageCapabilities").map((message) => message.ask)).toEqual(["never", "always"]);
	});

	it("warns the developer of a part that is on no element: a ref that was not passed on", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const page = openPage(HTML, {dev: true});
		page.agent.registerAsk({current: null}, "important");
		page.agent.refresh();
		await flush();
		expect(warn.mock.calls.flat().filter((text) => String(text).includes("is not on the page"))).toHaveLength(1);
	});

	it("warns the developer where nothing asks first beside what other people wrote", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const page = openPage(`<div id="notes">Hi</div><div id="mail">Hi</div>`, {ask: "never", dev: true});
		page.agent.registerRegion("notes", {label: "Notes", untrusted: true}, page.$("#notes"));
		page.agent.registerRegion("mail", {label: "Mail", untrusted: true}, page.$("#mail"));
		page.agent.registerAsk(page.$("#mail"), "important");
		await flush();
		const said = warn.mock.calls.flat().filter((text) => String(text).includes("nothing asks first there"));
		expect(said).toHaveLength(1);
		expect(said[0]).toContain("\"notes\"");
	});
});

it("the strictest counts", () => {
	expect([strictest("never"), strictest("never", "important"), strictest("important", "always", "never")]).toEqual(["never", "important", "always"]);
});
