import {elementOf, expect, idOf, test, written, type Shop} from "./harness.js";

const radix = (setup = "") => [`<main id="app"></main><script src="/radix.js"></script>`, "{}", setup] as const;
const log = (shop: Shop) => shop.page.locator("#log").innerText();
const yes = {confirmed: true};

test("components that answer a press and not a click: tabs, menus, lists, boxes, switches and dialogs", async ({open}) => {
	const shop = await open(...radix());
	const first = await shop.look();
	expect(elementOf(first, "Orders")).toMatchObject({role: "tab", checked: true, risk: "none"});
	expect(elementOf(first, "More")).toMatchObject({role: "button", expanded: false, risk: "none"});

	expect(await shop.use("Rules", {op: "click"})).toMatchObject({ok: true});
	const rules = await shop.look();
	expect(elementOf(rules, "Rules").checked).toBe(true);
	expect(written(rules)).toContain("No rules yet");

	// The menu opens on the press; what is in it asks by what it is called.
	const menu = await shop.use("More", {op: "click"});
	expect(menu).toMatchObject({ok: true});
	expect(elementOf(menu.snapshot!, "Duplicate").risk).toBe("unsure");
	expect(elementOf(menu.snapshot!, "Delete").risk).toBe("confirm");
	expect(await shop.use("Duplicate", {op: "click"})).toMatchObject({ok: false, error: "op_not_allowed"});
	expect(await log(shop)).toBe("");
	expect(await shop.use("Duplicate", {op: "click", ...yes})).toMatchObject({ok: true});
	expect(await log(shop)).toBe("duplicated");

	const list = await shop.use("Store", {op: "click"});
	expect(list.ok).toBe(true);
	expect(await shop.use("Airport", {op: "click"})).toMatchObject({ok: true});
	expect(await log(shop)).toBe("duplicated, store st_2");

	expect(await shop.use("Gift wrap", {op: "check", value: "true", ...yes})).toMatchObject({ok: true});
	expect(await shop.use("Gift wrap", {op: "check", value: "true", ...yes})).toMatchObject({ok: true});
	expect(await shop.use("Shop is open", {op: "check", value: "true", ...yes})).toMatchObject({ok: true});
	expect(await log(shop)).toBe("duplicated, store st_2, gift true, open true");

	const dialog = await shop.use("New discount", {op: "click"});
	expect(written(dialog.snapshot!)[0]).toBe("# New discount");
	expect(dialog.snapshot!.elements.map((element) => element.label)).toEqual(["Code", "Save", "Close"]);
	const {snapshot} = await shop.ask({op: "fill", snapshotId: dialog.snapshot!.snapshotId, args: {fields: [{target: idOf(dialog.snapshot!, "Code"), value: "SUMMER"}]}});
	expect(elementOf(snapshot!, "Code").value).toBe("SUMMER");
	expect(await shop.use("Close", {op: "click"})).toMatchObject({ok: true});
	expect(written(await shop.look())).toContain("No rules yet");
});

test("a button that asks runs only once the person said yes; each press runs it once", async ({open}) => {
	const shop = await open(`<main><h1>Orders</h1><table><tr><td>#1041</td><td><button type="button" onclick="count.textContent = Number(count.textContent) + 1">Refund</button></td></tr></table><p>Refunds: <b id="count">0</b></p></main>`);
	const snapshot = await shop.look();
	const target = idOf(snapshot, "Refund");
	expect(elementOf(snapshot, "Refund").risk).toBe("confirm");
	expect(await shop.ask({op: "act", target, snapshotId: snapshot.snapshotId, args: {op: "click"}})).toMatchObject({ok: false, error: "op_not_allowed"});
	expect(await shop.page.locator("#count").innerText()).toBe("0");
	expect(await shop.ask({op: "act", target, snapshotId: snapshot.snapshotId, args: {op: "click", confirmed: true}})).toMatchObject({ok: true});
	expect(await shop.page.locator("#count").innerText()).toBe("1");
});

test("a long form is filled whole, though each field changes the words around the others", async ({open}) => {
	const shop = await open(`<main><h1>New order</h1><form onsubmit="event.preventDefault()">
		<table>
			<tr><th>Product</th><th>Quantity</th><th>Price</th><th>Total</th></tr>
			<tr><td>Lantern</td><td><input aria-label="Quantity" class="q"></td><td><input aria-label="Price" class="p"></td><td class="t">$0</td></tr>
			<tr><td>Candle</td><td><input aria-label="Quantity" class="q"></td><td><input aria-label="Price" class="p"></td><td class="t">$0</td></tr>
		</table>
		<label for="note">Note</label><textarea id="note"></textarea><small id="left">0 of 100</small>
		<p id="sum">Total: $0</p><button>Place order</button></form></main>`, "{}", `
		document.querySelector("form").addEventListener("input", () => {
			let sum = 0;
			for (const row of document.querySelectorAll("tr:has(.q)")) {
				const total = row.querySelector(".q").value * row.querySelector(".p").value;
				row.querySelector(".t").textContent = "$" + total;
				sum += total;
			}
			document.getElementById("sum").textContent = "Total: $" + sum;
			document.getElementById("left").textContent = document.getElementById("note").value.length + " of 100";
		})`);
	const snapshot = await shop.look();
	const field = (label: string, on: string, value: string) => ({target: idOf(snapshot, label, on), value});
	const answer = await shop.ask({op: "fill", snapshotId: snapshot.snapshotId, args: {fields: [
		field("Quantity", "Lantern", "2"), field("Price", "Lantern", "30"), field("Quantity", "Candle", "5"), field("Price", "Candle", "4"), field("Note", "", "Ring twice"),
	]}});
	expect(answer).toMatchObject({ok: true});
	expect(written(answer.snapshot!)).toEqual(expect.arrayContaining(["Lantern | [Quantity] | [Price] | $60", "Candle | [Quantity] | [Price] | $20", "Total: $80"]));
	expect(elementOf(answer.snapshot!, "Quantity", "Candle").value).toBe("5");
	expect(elementOf(answer.snapshot!, "Note").value).toBe("Ring twice");
});

test("a list sorted by what is typed never puts a value into another record", async ({open}) => {
	const shop = await open(`<main><h1>Prices</h1><div id="rows"></div></main>`, "{}", `
		const items = [{name: "Lantern", price: 30}, {name: "Candle", price: 4}, {name: "Match", price: 1}];
		const box = document.getElementById("rows");
		// Rows are numbered by their place: the elements stay where they are, and the records move through them.
		box.innerHTML = items.map(() => "<div class='row'><span></span><input aria-label='Price'></div>").join("");
		const draw = () => [...box.children].forEach((row, i) => { row.children[0].textContent = items[i].name; row.children[1].value = items[i].price; });
		box.addEventListener("input", (event) => { items[[...box.children].indexOf(event.target.parentElement)].price = Number(event.target.value); items.sort((a, b) => b.price - a.price); draw(); });
		window.items = items; draw()`);
	const snapshot = await shop.look();
	const of = (name: string) => idOf(snapshot, "Price", name);
	const answer = await shop.ask({op: "fill", snapshotId: snapshot.snapshotId, args: {fields: [{target: of("Match"), value: "99"}, {target: of("Candle"), value: "50"}]}});
	const prices = await shop.page.evaluate(() => Object.fromEntries((window as unknown as {items: Array<{name: string; price: number}>}).items.map(({name, price}) => [name, price])));
	expect(prices).toEqual({Lantern: 30, Match: 99, Candle: 50});
	expect(answer).toMatchObject({ok: true});
	expect(answer.snapshot!.page!.places).toEqual(["Match", "Candle", "Lantern"]);
});

test("the keyboard stays in the chat while the person writes there", async ({open, page}) => {
	const shop = await open(`<main><button type="button" onclick="log.textContent += 'pressed '">Details</button><p id="log"></p></main>`);
	await page.evaluate(() => document.getElementById("chat")!.focus());
	expect(await shop.use("Details", {op: "click", ...yes})).toMatchObject({ok: true});
	expect(await page.evaluate(() => document.activeElement?.id)).toBe("chat");
	await page.evaluate(() => (document.activeElement as HTMLElement).blur());
	expect(await shop.use("Details", {op: "click", ...yes})).toMatchObject({ok: true});
	expect(await page.evaluate(() => document.activeElement?.localName)).toBe("button");
	expect(await log(shop)).toBe("pressed pressed");
});

test("a box that is drawn by its label is ticked, and its real state read", async ({open}) => {
	const shop = await open(`<main><form><label><input type="checkbox" id="a" style="display:none"><span>Send a receipt</span></label><label for="b">Print it</label><input type="checkbox" id="b" style="position:absolute;opacity:0;width:1px;height:1px"><button>Save</button></form></main>`);
	expect(elementOf(await shop.look(), "Send a receipt")).toMatchObject({role: "checkbox", checked: false, ops: ["check"], risk: "none"});
	for (const label of ["Send a receipt", "Print it"]) expect(await shop.use(label, {op: "check", value: "true"})).toMatchObject({ok: true});
	expect(await shop.page.evaluate(() => [...document.querySelectorAll("input")].map((box) => box.checked))).toEqual([true, true]);
	expect(elementOf(await shop.look(), "Send a receipt").checked).toBe(true);
});

test("the page shows what a card is about, and what the agent points at", async ({open, page}) => {
	const shop = await open(`<main style="height:3000px"><h1>Orders</h1><button type="button" style="margin-top:2000px" id="low">Delete</button></main>`);
	const frame = () => page.evaluate(() => {
		const root = document.querySelector("autotalk-page-outline")?.shadowRoot;
		if (!root) return null;
		const [box, target] = [root.querySelector(".frame")!.getBoundingClientRect(), document.getElementById("low")!.getBoundingClientRect()];
		return {around: box.top <= target.top && box.bottom >= target.bottom && box.left <= target.left && box.right >= target.right, onScreen: target.top > 0 && target.bottom < innerHeight, words: (root.querySelector(".words") as HTMLElement).innerText};
	});
	const id = idOf(await shop.look(), "Delete");
	await shop.say({type: "pageControl", active: false, mark: id});
	await expect.poll(frame).toEqual({around: true, onScreen: true, words: ""});
	// It is not the page's: it is not read, and a press goes through it.
	expect(JSON.stringify(await shop.look())).not.toContain("outline");
	expect(await page.evaluate(() => { const {left, top, width, height} = document.getElementById("low")!.getBoundingClientRect(); return document.elementFromPoint(left + width / 2, top + height / 2)?.id; })).toBe("low");
	await shop.say({type: "pageControl", active: false, mark: null});
	await expect.poll(frame).toBeNull();

	expect(await shop.ask({op: "point", target: id, args: {title: "Here", text: "<b>Deletes</b> the order"}})).toMatchObject({ok: true});
	await expect.poll(async () => (await frame())?.words).toBe("Here\n<b>Deletes</b> the order");
	await shop.say({type: "guideClear"});
	await expect.poll(frame).toBeNull();
});

test("the frame on the page goes with the chat it was drawn for", async ({open, page}) => {
	const shop = await open(`<main><h1>Orders</h1><button type="button">Delete</button></main>`);
	await shop.say({type: "pageControl", active: false, mark: idOf(await shop.look(), "Delete")});
	await expect(page.locator("autotalk-page-outline")).toHaveCount(1);
	await page.evaluate(() => document.getElementById("chat")!.remove());
	await expect(page.locator("autotalk-page-outline")).toHaveCount(0);
});

test("what the server says a moment after a press is in the answer to it", async ({open}) => {
	const shop = await open(`<main><h1>New discount</h1>
		<form onsubmit="event.preventDefault(); setTimeout(() => { said.textContent = 'The largest value is 90.'; }, 850)"><label>Percent off <input></label><button>Save discount</button></form>
		<p id="said" role="alert"></p>
		<label>Search <input oninput="clearTimeout(window.t); window.t = setTimeout(() => { found.textContent = 'Found: ' + this.value; }, 700)"></label><p id="found">All orders</p></main>`);
	const saved = await shop.use("Save discount", {op: "click", ...yes});
	expect(saved).toMatchObject({ok: true, snapshot: {messages: [{role: "alert", text: "The largest value is 90."}]}});
	// A search waits for the typing to end, and then for its answer.
	const searched = await shop.ask({op: "fill", snapshotId: saved.snapshot!.snapshotId, args: {fields: [{target: idOf(saved.snapshot!, "Search"), value: "Ana"}]}});
	expect(written(searched.snapshot!)).toContain("Found: Ana");
});

test("a part that says it is loading is waited for, but not one that always says so, nor a page that never stands still", async ({open}) => {
	const shop = await open(`<main><h1>Sales</h1><div aria-busy="true">More below</div>
		<button type="button" onclick="sales.setAttribute('aria-busy', 'true'); setTimeout(() => { total.textContent = '$1,234'; sales.removeAttribute('aria-busy'); }, 3600)">Show the month</button>
		<section id="sales"><p>Total: <b id="total">$0</b></p></section>
		<button type="button" onclick="setInterval(() => { clock.textContent = Date.now(); }, 200)">Start the clock</button><p id="clock">0</p></main>`);
	const timed = async (label: string) => {
		const before = Date.now();
		const answer = await shop.use(label, {op: "click", ...yes});
		return {ms: Date.now() - before, text: written(answer.snapshot!).join("\n")};
	};
	const month = await timed("Show the month");
	expect(month.text).toContain("Total: $1,234");
	const clock = await timed("Start the clock");
	expect(clock.ms).toBeGreaterThan(2900);
	expect(clock.ms).toBeLessThan(5000);
});
