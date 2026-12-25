/** How much is asked first in a dialog or a menu that a page draws at its end: as much as around the button that opened it. */
import {elementOf, expect, test, type Shop} from "./harness.js";

/** Tasks, where nothing asks first, and payments, where the page says that it must; the app itself never asks. */
const page = `<main>
	<section id="tasks"><h2>Tasks</h2><button type="button" data-opens="task">Open task</button><button type="button" aria-haspopup="menu" data-opens="menu">Task menu</button></section>
	<section id="payments"><h2>Payments</h2><button type="button" data-opens="payment">Open payment</button><button type="button" aria-haspopup="menu" data-opens="menu">Payment menu</button></section>
	<button type="button" data-opens="plain">Open notes</button>
</main><div id="end"></div>`;
const areas = `agent.registerAsk(document.querySelector("#tasks"), "never"); agent.registerAsk(document.querySelector("#payments"), "important")`;
const script = (late = 0) => `
	const draw = (html) => setTimeout(() => { end.innerHTML = html; }, ${late});
	window.dialog = (name) => draw("<div role='dialog' aria-label='" + name + "'><button type='button'>Delete</button><button type='button' data-opens='" + name + " 2'>Next</button></div>");
	document.addEventListener("click", ({target}) => {
		const {opens} = target.dataset;
		if (!opens) return;
		if (opens === "menu") draw("<div role='menu'><div role='menuitem' data-opens='from menu'>Remove…</div></div>");
		else window.dialog(opens);
	})`;
const asks = async (shop: Shop, label = "Delete") => elementOf(await shop.look(), label).ask;
const press = (shop: Shop, name: string) => shop.page.getByText(name, {exact: true}).click();
const settled = (shop: Shop) => shop.page.waitForTimeout(1200);

for (const [how, late] of [["at once", 0], ["once a server answered", 300]] as const) {
	test(`a dialog drawn ${how} has the word of its button's area, by whoever opened it`, async ({open}) => {
		const shop = await open(page, `{ask: "never"}`, `${areas}; ${script(late)}`);
		for (const [button, ask] of [["Open payment", "important"], ["Open task", "never"], ["Open notes", undefined]] as const) {
			await press(shop, button);
			await settled(shop);
			expect(await asks(shop), button).toBe(ask);
			await shop.page.evaluate(() => { document.getElementById("end")!.innerHTML = ""; });
			await settled(shop);
			expect(await shop.use(button, {op: "click", confirmed: true})).toMatchObject({ok: true});
			await settled(shop);
			expect(await asks(shop), `${button}, by the agent`).toBe(ask);
			await shop.page.evaluate(() => { document.getElementById("end")!.innerHTML = ""; });
			await settled(shop);
		}
	});
}

test("what a menu's entry opens, and another page of the same dialog, are still of that area", async ({open}) => {
	const shop = await open(page, `{ask: "never"}`, `${areas}; ${script()}`);
	await press(shop, "Payment menu");
	await shop.page.waitForTimeout(100);
	expect(await asks(shop, "Remove…")).toBe("important");
	await press(shop, "Remove…");
	await settled(shop);
	expect(await asks(shop)).toBe("important");
	await press(shop, "Next");
	await settled(shop);
	expect(await asks(shop)).toBe("important");
});

test("where nobody can say which button it was, the strictest that is said anywhere counts", async ({open}) => {
	const shop = await open(page, `{ask: "never"}`, `${areas}; ${script(300)}`);
	// By itself, long after anything was pressed.
	await shop.page.evaluate(() => (window as unknown as {dialog: (name: string) => void}).dialog("session"));
	await settled(shop);
	expect(await asks(shop)).toBe("important");
	await shop.page.evaluate(() => { document.getElementById("end")!.innerHTML = ""; });
	await settled(shop);
	// Two pressed before either answered.
	await press(shop, "Open payment");
	await press(shop, "Open task");
	await settled(shop);
	expect(await asks(shop)).toBe("important");
});

test("one that is still there when something of another area is pressed may show that by now", async ({open}) => {
	const shop = await open(page, `{ask: "never"}`, `${areas}; ${script()}`);
	await press(shop, "Open task");
	await settled(shop);
	expect(await asks(shop)).toBe("never");
	await shop.page.evaluate(() => {
		document.querySelector<HTMLElement>("[data-opens=payment]")!.removeAttribute("data-opens");
	});
	await press(shop, "Open payment");
	await settled(shop);
	expect(await asks(shop)).toBe("important");
});

test("without an area only the app's word counts", async ({open}) => {
	const shop = await open(page, `{ask: "never"}`, script());
	await press(shop, "Open payment");
	await settled(shop);
	expect(await asks(shop)).toBeUndefined();
});

/** A payments part with something laid over it, or beside it, and a button far from both. */
const cart = (inside: string, outside = "") => `<header><button type="button" onclick="document.querySelector('#layer')?.removeAttribute('hidden')">Cart</button><button type="button">Theme</button></header><section id="payments"><h2>Payments</h2>${inside}</section><div id="end">${outside}</div>`;
const payments = (ask = "important") => `agent.registerAsk(document.querySelector("#payments"), "${ask}")`;
const never = `{ask: "never"}`;

for (const [what, open_, close] of [["a dialog", `<div id="layer" role="dialog" aria-label="Cart" hidden>`, "</div>"], ["a native one", `<dialog id="layer" open hidden>`, "</dialog>"], ["a menu", `<div id="layer" role="menu" hidden>`, "</div>"]] as const) {
	test(`${what} that stands in an area has its word, though a button elsewhere opened it`, async ({open}) => {
		const shop = await open(cart(`${open_}<button type="button">Delete</button>${close}`), never, payments());
		await press(shop, "Cart");
		await settled(shop);
		expect(await asks(shop)).toBe("important");
		await press(shop, "Theme");
		await settled(shop);
		expect(await asks(shop)).toBe("important");
	});
}

test("a menu that is always there, in a part where nothing asks, stays so whatever is pressed beside it", async ({open}) => {
	const shop = await open(`<section id="tasks"><div role="menu"><button type="button">Delete</button></div></section>` + cart(""), never, `${payments()}; agent.registerAsk(document.querySelector("#tasks"), "never")`);
	expect(await asks(shop)).toBe("never");
	await press(shop, "Theme");
	await settled(shop);
	expect(await asks(shop)).toBe("never");
});

test("one that is open when the page starts belongs to nobody: the strictest counts, but inside of an area", async ({open}) => {
	const dialog = `<div role="dialog" aria-label="Pay"><button type="button">Delete</button></div>`;
	const outside = await open(cart("", dialog), never, payments());
	expect(await asks(outside)).toBe("important");
	const inside = await open(cart(dialog), never, payments("always"));
	expect(await asks(inside)).toBe("always");
});

test("a dialog keeps the word of its area when that is gone from the page", async ({open}) => {
	const shop = await open(page, never, `const gone = agent.registerAsk(document.querySelector("#payments"), "important"); window.leave = () => { gone(); document.querySelector("#payments").remove(); }; ${script()}`);
	await press(shop, "Open payment");
	await settled(shop);
	await shop.page.evaluate(() => (window as unknown as {leave: () => void}).leave());
	expect(await asks(shop)).toBe("important");
});

for (const [what, html] of [
	["a popover", `<div popover="manual" id="laid"><button type="button">Delete</button></div>`], ["a modal without a role", `<div aria-modal="true"><button type="button">Delete</button></div>`],
	["a tooltip with a question in it", `<div role="tooltip"><button type="button">Delete</button></div>`], ["a box laid over the page", `<div role="presentation" style="position: fixed; inset: 20px"><div><button type="button">Delete</button></div></div>`],
	["a box in a holder at the page's end", `<div><div style="position: absolute; top: 40px"><button type="button">Delete</button></div></div>`],
] as const) {
	test(`${what}, outside of every area, asks as the strictest part of the page`, async ({open}) => {
		const shop = await open(cart(""), never, `${payments()}; document.body.insertAdjacentHTML("beforeend", ${JSON.stringify(html)}); document.querySelector("#laid")?.showPopover()`);
		expect(await asks(shop)).toBe("important");
	});
}

test("the page itself, beside an area, has the app's word: a toolbar that stays in place too", async ({open}) => {
	const shop = await open(`<main><div style="position: fixed; top: 0"><button type="button">Delete</button></div>${cart("")}</main>`, never, payments());
	expect(await asks(shop)).toBeUndefined();
});

test("a shortcut, or a server that takes seconds, leaves it unsure which button it was", async ({open}) => {
	const shop = await open(page, never, `${areas}; ${script()}; document.addEventListener("keydown", ({key}) => { if (key === "p") window.dialog("payment"); })`);
	await press(shop, "Tasks");
	await shop.page.keyboard.press("p");
	await settled(shop);
	expect(await asks(shop)).toBe("important");

	const slow = await open(page, never, `${areas}; ${script(4600)}`);
	await press(slow, "Open payment");
	await slow.page.waitForTimeout(4200);
	await press(slow, "Tasks");
	await slow.page.waitForTimeout(700);
	expect(await asks(slow)).toBe("important");
});

/** Tasks, where nothing asks, and payments, with a dialog that the page's own code can open: `pay()`. */
const pages = `<section id="tasks"><h2>Tasks</h2><button type="button">Refresh</button><button type="button" id="task">Open task</button></section>
	<section id="payments"><h2>Payments</h2><button type="button" id="open">Open payment</button><table id="table"><tr><td>#1</td></tr></table></section><div id="panel"></div><div id="end"></div>`;
const invoice = `<div role="dialog" aria-label="Payment"><button type="button">Delete</button></div>`;
const pay = `window.pay = () => { document.querySelector("#end").innerHTML = ${JSON.stringify(invoice)}; }`;
const payNow = (shop: Shop) => shop.page.evaluate(() => (window as unknown as {pay: () => void}).pay());

for (const ms of [2000, 6000]) {
	test(`one that opens by itself ${ms} ms after a press is not that button's`, async ({open}) => {
		const shop = await open(pages, never, `${areas}; ${pay}`);
		await press(shop, "Refresh");
		await shop.page.waitForTimeout(ms);
		await payNow(shop);
		expect(await asks(shop)).toBe("important");
	});
}

test("nor is one that a list's own action or a function of the page opens, after the agent pressed something else", async ({open}) => {
	const shop = await open(pages, never, `${areas}; ${pay}; agent.registerRegion("invoices", {label: "Invoices", rows: () => [{key: "a", cells: ["#1"]}], rowActions: {open: () => window.pay()}}, document.querySelector("#table"));
		agent.registerFunction("checkout", {label: "Check out", description: "Opens the payment", risk: "none", run: () => window.pay()})`);
	for (const request of [{op: "act", target: {region: "invoices", rowKey: "a"}, args: {op: "open"}}, {op: "call", target: "checkout", args: {params: {}}}]) {
		expect(await shop.use("Refresh", {op: "click", confirmed: true})).toMatchObject({ok: true});
		await shop.page.waitForTimeout(1500);
		expect(await shop.ask({...request, snapshotId: (await shop.look()).snapshotId})).toMatchObject({ok: true});
		expect(await asks(shop), request.op).toBe("important");
		await shop.page.evaluate(() => { document.getElementById("end")!.innerHTML = ""; });
	}
});

test("a dialog that says to wait, and then the real one", async ({open}) => {
	const shop = await open(pages, never, `${areas}; ${pay}; document.querySelector("#open").onclick = () => { document.querySelector("#end").innerHTML = "<div role='dialog' aria-label='Loading'>Loading</div>"; setTimeout(window.pay, 1500); }`);
	await press(shop, "Refresh");
	await settled(shop);
	await press(shop, "Open payment");
	await shop.page.waitForTimeout(2000);
	expect(await asks(shop)).toBe("important");
});

test("a panel that stays open and shows the payment, while its button opens a menu too", async ({open}) => {
	const shop = await open(pages, never, `${areas}; const panel = document.querySelector("#panel"); document.querySelector("#task").onclick = () => { panel.innerHTML = ${JSON.stringify(invoice)}; };
		document.querySelector("#open").onclick = () => { panel.querySelector("button").textContent = "Remove"; document.querySelector("#end").innerHTML = "<div role='menu'><div role='menuitem'>Cash</div></div>"; }`);
	await press(shop, "Open task");
	await settled(shop);
	expect(await asks(shop)).toBe("never");
	await press(shop, "Open payment");
	await settled(shop);
	expect(await asks(shop, "Remove")).toBe("important");
});

test("one whose button nobody knows keeps the strictest that was said while it was open, also when that area is gone", async ({open}) => {
	const shop = await open(`${pages.replace(`<div id="end"></div>`, `<div id="end">${invoice}</div>`)}`, never, `const gone = agent.registerAsk(document.querySelector("#payments"), "important"); window.leave = () => { gone(); document.querySelector("#payments").remove(); }`);
	expect(await asks(shop)).toBe("important");
	await shop.page.evaluate(() => (window as unknown as {leave: () => void}).leave());
	expect(await asks(shop)).toBe("important");
});

test("a key that changes what an open dialog shows leaves it unsure whose that is", async ({open}) => {
	const shop = await open(pages, never, `${areas}; document.querySelector("#task").onclick = () => { document.querySelector("#panel").innerHTML = ${JSON.stringify(invoice)}; }`);
	await press(shop, "Open task");
	await settled(shop);
	expect(await asks(shop)).toBe("never");
	await shop.page.keyboard.press("j");
	expect(await asks(shop)).toBe("important");
});

/** The payments leave the page, with what the code says of them: `leave()`. */
const leaving = `agent.registerAsk(document.querySelector("#tasks"), "never"); const gone = agent.registerAsk(document.querySelector("#payments"), "important"); window.leave = () => { gone(); document.querySelector("#payments").remove(); }; ${pay}`;
const leave = (shop: Shop) => shop.page.evaluate(() => (window as unknown as {leave: () => void}).leave());
const opensPayment = `document.querySelector("#open").onclick = window.pay`;

for (const [what, next] of [
	["copies something", (shop: Shop) => shop.page.keyboard.press("Control+c")],
	["uses a key", (shop: Shop) => shop.page.keyboard.press("j")],
	["presses something beside it", (shop: Shop) => press(shop, "Refresh")],
] as const) {
	test(`a dialog keeps the setting it had: its area is gone, and the user ${what}`, async ({open}) => {
		const shop = await open(pages, never, `${leaving}; ${opensPayment}`);
		await press(shop, "Open payment");
		await settled(shop);
		await leave(shop);
		expect(await asks(shop)).toBe("important");
		await next(shop);
		await settled(shop);
		expect(await asks(shop)).toBe("important");
	});
}

test("copying something leaves a dialog what it was", async ({open}) => {
	const shop = await open(pages, never, `${areas}; document.querySelector("#task").onclick = () => { document.querySelector("#panel").innerHTML = ${JSON.stringify(invoice)}; }`);
	await press(shop, "Open task");
	await settled(shop);
	for (const key of ["Control+a", "Control+c", "Meta+c"]) await shop.page.keyboard.press(key);
	expect(await asks(shop)).toBe("never");
	await shop.page.keyboard.press("Control+k");
	expect(await asks(shop)).toBe("important");
});

test("one that stands in another area keeps its button's setting when a key makes it unsure", async ({open}) => {
	const shop = await open(`<section id="tasks"><h2>Tasks</h2><div id="end"></div></section><section id="payments"><button type="button" id="open">Open payment</button></section>`, never, `${areas}; ${pay}; ${opensPayment}`);
	await press(shop, "Open payment");
	await settled(shop);
	expect(await asks(shop)).toBe("important");
	await shop.page.keyboard.press("j");
	expect(await asks(shop)).toBe("important");
});

test("a dialog that takes the place of the part that opened it, after another press or by a function of the page", async ({open}) => {
	const inPlace = `${leaving}; const instead = () => { window.leave(); window.pay(); }`;
	const pressed = await open(pages, never, `${inPlace}; document.querySelector("#open").onclick = instead`);
	await press(pressed, "Refresh");
	await settled(pressed);
	await press(pressed, "Open payment");
	await settled(pressed);
	expect(await asks(pressed)).toBe("important");

	const called = await open(pages, never, `${inPlace}; agent.registerFunction("checkout", {label: "Check out", description: "Opens the payment", risk: "none", run: instead})`);
	await called.look();
	expect(await called.ask({op: "call", target: "checkout", args: {params: {}}})).toMatchObject({ok: true});
	// The agent can take its time to look again.
	await called.page.waitForTimeout(11_000);
	expect(await asks(called)).toBe("important");
});

for (const [how, style] of [["out of sight", "transform: translateX(100%)"], ["transparent", "opacity: 0; pointer-events: none"], ["open", ""]] as const) {
	test(`a drawer beside the app that says no role and is ${how} at the start`, async ({open}) => {
		const shop = await open(`<div id="root">${pages}</div><div id="drawer" style="position: fixed; top: 0; right: 0; width: 200px; height: 100px; ${style}"><button type="button">Delete</button></div>`, never,
			`${leaving}; document.querySelector("#open").onclick = () => { document.querySelector("#drawer").style.cssText += "; transform: none; opacity: 1; pointer-events: auto"; }`);
		await shop.look();
		await press(shop, "Open payment");
		await settled(shop);
		expect(await asks(shop)).toBe("important");
		await leave(shop);
		expect(await asks(shop)).toBe("important");
	});
}

test("what has a place of its own within the app stays the app's, also once the areas are gone", async ({open}) => {
	const shop = await open(`<div id="root">${pages}<div style="position: absolute; bottom: 0"><button type="button">Hide</button></div></div>`, never, `${leaving}; document.querySelector("#tasks").remove()`);
	expect(await asks(shop, "Hide")).toBeUndefined();
	await leave(shop);
	expect(await asks(shop, "Hide")).toBeUndefined();
});

/** The whole of it never asks but for its payments, and its dialogs are drawn at its end: no portal. */
const nested = `<header><button type="button" id="quick">Quick payment</button></header><main><section id="tasks"><h2>Tasks</h2><button type="button">Refresh</button><div role="menu" aria-label="Views"><button type="button">Hide</button></div></section>
	<section id="payments"><h2>Payments</h2><button type="button" id="open">Open payment</button><table id="table"><tr><td>#1</td></tr></table></section><div id="end"></div></main>`;
const nestedAreas = `agent.registerAsk(document.querySelector("main"), "never"); agent.registerAsk(document.querySelector("#payments"), "important"); ${pay}`;
const opensAfter = (ms: number) => `document.querySelector("#open").onclick = () => setTimeout(window.pay, ${ms})`;

for (const [how, setup, use] of [
	["after a slow server's answer", opensAfter(1500), async (shop: Shop) => { await press(shop, "Open payment"); await shop.page.waitForTimeout(2000); }],
	["after a very slow one", opensAfter(3000), async (shop: Shop) => { await press(shop, "Open payment"); await shop.page.waitForTimeout(3500); }],
	["with another press before", opensAfter(100), async (shop: Shop) => { await press(shop, "Refresh"); await shop.page.waitForTimeout(2000); await press(shop, "Open payment"); await settled(shop); }],
	["by a button outside of every part", `document.querySelector("#quick").onclick = window.pay`, async (shop: Shop) => { await press(shop, "Quick payment"); await settled(shop); }],
	["by a list's own action", `agent.registerRegion("invoices", {label: "Invoices", rows: () => [{key: "a", cells: ["#1"]}], rowActions: {open: () => window.pay()}}, document.querySelector("#table"))`,
		async (shop: Shop) => { expect(await shop.ask({op: "act", target: {region: "invoices", rowKey: "a"}, args: {op: "open"}, snapshotId: (await shop.look()).snapshotId})).toMatchObject({ok: true}); }],
] as const) {
	test(`a dialog within a part that never asks has at least its button's setting: opened ${how}`, async ({open}) => {
		const shop = await open(nested, `{}`, `${nestedAreas}; ${setup}`);
		await use(shop);
		expect(await asks(shop)).toBe("important");
		// Nor does a key, or a press elsewhere, take it away.
		await shop.page.keyboard.press("j");
		await press(shop, "Refresh");
		await settled(shop);
		expect(await asks(shop)).toBe("important");
	});
}

/** What the agent uses with no press that could be heard. */
const field = (html: string) => nested.replace(`<button type="button" id="open">Open payment</button>`, `$&${html}`);
for (const [how, page, setup, request] of [
	["a handler of a declared button", nested, `agent.registerElement("pay", document.querySelector("#open"), {label: "Pay now", ops: ["click"], risk: "none", handlers: {click: () => window.pay()}})`, {op: "act", target: "pay", args: {op: "click"}}],
	["a choice in a field", field(`<label>What <select id="what"><option value="">None</option><option value="r">Refund</option></select></label>`), `document.querySelector("#what").onchange = window.pay`, {op: "act", label: "What", args: {op: "select", value: "r"}}],
	["a text in a field", field(`<label>Payee <input id="payee"></label>`), `document.querySelector("#payee").oninput = window.pay`, {op: "fill", label: "Payee"}],
] as const) {
	test(`${how} opens a dialog within a part that never asks, or changes one that is open`, async ({open}) => {
		const use = async (shop: Shop) => {
			const reading = await shop.look();
			const target = "target" in request ? request.target : elementOf(reading, request.label).id;
			const answer = request.op === "fill" ? {op: "fill", args: {fields: [{target, value: "Ana"}]}} : {op: "act", target, args: request.args};
			expect(await shop.ask({...answer, snapshotId: reading.snapshotId})).toMatchObject({ok: true});
		};
		const opens = await open(page, `{}`, `${nestedAreas}; ${setup}`);
		await use(opens);
		expect(await asks(opens)).toBe("important");

		const changes = await open(page.replace(`Refresh</button>`, `Refresh</button><button type="button" id="task">Open task</button>`), `{}`, `${nestedAreas}; document.querySelector("#task").onclick = window.pay;
			window.pay = () => { document.querySelector("#end button").textContent = "Remove"; }; ${setup}`);
		await press(changes, "Open task");
		await settled(changes);
		expect(await asks(changes)).toBe("never");
		await use(changes);
		expect(await asks(changes, "Remove")).toBe("important");
	});
}

test("a list without an element has the whole app's setting", async ({open}) => {
	const shop = await open(nested, `{}`, `${nestedAreas}; agent.registerRegion("invoices", {label: "Invoices", rows: () => [{key: "a", cells: ["#1"]}], rowActions: {open: () => window.pay()}})`);
	expect(await shop.ask({op: "act", target: {region: "invoices", rowKey: "a"}, args: {op: "open"}, snapshotId: (await shop.look()).snapshotId})).toMatchObject({ok: true});
	expect(await asks(shop)).toBe("important");
});

test("what a waiting dialog gives way to is of its button too, with a press elsewhere just before", async ({open}) => {
	const shop = await open(pages, never, `${areas}; ${pay}; document.querySelector("#open").onclick = () => { document.querySelector("#end").innerHTML = "<div role='dialog' aria-label='Loading'>Loading</div>"; setTimeout(window.pay, 2500); }`);
	await press(shop, "Open payment");
	await shop.page.waitForTimeout(2000);
	await press(shop, "Refresh");
	await settled(shop);
	expect(await asks(shop)).toBe("important");
});

test("a list that is always there takes the setting of what is pressed beside it, unless it is registered itself", async ({open}) => {
	for (const [own, expected] of [["", "important"], [`agent.registerAsk(document.querySelector("[role=menu]"), "never")`, "never"]] as const) {
		const shop = await open(nested, `{}`, `${nestedAreas}; ${own}`);
		expect(await asks(shop, "Hide")).toBe("never");
		await press(shop, "Open payment");
		await settled(shop);
		expect(await asks(shop, "Hide")).toBe(expected);
	}
});

test("in a part that never asks, a menu that is always there and a dialog of its own don't ask", async ({open}) => {
	const shop = await open(nested.replace("Refresh</button>", `Refresh</button><button type="button" id="task">Open task</button>`), `{}`, `${nestedAreas}; document.querySelector("#task").onclick = window.pay`);
	expect(await asks(shop, "Hide")).toBe("never");
	await press(shop, "Open task");
	await settled(shop);
	expect(await asks(shop)).toBe("never");
	expect(await asks(shop, "Hide")).toBe("never");
});

test("a panel within such a part that a list's own action fills with a payment", async ({open}) => {
	const shop = await open(nested.replace("Refresh</button>", `Refresh</button><button type="button" id="task">Open task</button>`), `{}`, `${nestedAreas}; document.querySelector("#task").onclick = window.pay;
		agent.registerRegion("invoices", {label: "Invoices", rows: () => [{key: "a", cells: ["#1"]}], rowActions: {open: () => { document.querySelector("#end button").textContent = "Remove"; }}}, document.querySelector("#table"))`);
	await press(shop, "Open task");
	await settled(shop);
	expect(await asks(shop)).toBe("never");
	expect(await shop.ask({op: "act", target: {region: "invoices", rowKey: "a"}, args: {op: "open"}, snapshotId: (await shop.look()).snapshotId})).toMatchObject({ok: true});
	expect(await asks(shop, "Remove")).toBe("important");
});

test("the holder of a registered dialog is not taken for the app", async ({open}) => {
	const shop = await open(`<div id="root"><p>Orders</p><div style="position: absolute; bottom: 0"><button type="button">Hide</button></div></div><div id="modals"><div role="dialog" aria-label="Payment"><button type="button">Delete</button></div></div>`, never,
		`const gone = agent.registerAsk(document.querySelector("[role=dialog]"), "important"); window.leave = () => { gone(); document.querySelector("[role=dialog]").remove(); }`);
	expect(await asks(shop)).toBe("important");
	await leave(shop);
	expect(await asks(shop, "Hide")).toBeUndefined();
});

test("a menu that lets nothing else be pressed is of its button's area, though the click ends on the page", async ({open}) => {
	const shop = await open(`<main id="app"></main><section id="payments"><button type="button">Pay</button></section><script src="/radix.js"></script>`, `{}`,
		`agent.registerAsk(document.querySelector("#app"), "never"); agent.registerAsk(document.querySelector("#payments"), "always")`);
	await press(shop, "More");
	await settled(shop);
	expect(await asks(shop)).toBe("never");
});

test("with only what is declared, a dialog still belongs to the area of its button", async ({open}) => {
	const shop = await open(page, `{ask: "never", automatic: false}`, `${areas}; ${script()}; agent.registerElement("it", () => document.querySelector("#end button"), {label: "It", ops: ["click"]})`);
	for (const [button, ask] of [["Open task", "never"], ["Open payment", "important"]] as const) {
		await press(shop, button);
		await settled(shop);
		const {snapshot} = await shop.ask({op: "snapshot", args: {}, automatic: undefined});
		expect(snapshot!.elements.find(({id}) => id === "it")!.ask, button).toBe(ask);
	}
});

test("the dialog of a component library, opened from an area, belongs to it", async ({open}) => {
	const shop = await open(`<main id="app"></main><script src="/radix.js"></script>`, `{ask: "never"}`,
		`agent.registerAsk(() => [...document.querySelectorAll("button")].find((one) => one.textContent === "New discount"), "important"); agent.registerAsk(() => [...document.querySelectorAll("button")].find((one) => one.textContent === "More"), "always")`);
	expect(await shop.use("New discount", {op: "click", confirmed: true})).toMatchObject({ok: true});
	expect(await asks(shop, "Save")).toBe("important");
	await shop.page.keyboard.press("Escape");
	await settled(shop);
	expect(await shop.use("More", {op: "click", confirmed: true})).toMatchObject({ok: true});
	expect(await asks(shop, "Delete")).toBe("always");
});
