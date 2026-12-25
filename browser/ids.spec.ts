import {elementOf, expect, idOf, SITE, test, type Shop} from "./harness.js";

/** A list that says which order was opened, in the page itself. */
const list = (rows: string) => `<main><h1>Orders</h1><div id="list">${rows}</div><p id="log"></p></main>
	<script>
		document.getElementById("list").addEventListener("click", (event) => {
			const link = event.target.closest("a");
			if (!link) return;
			event.preventDefault();
			document.getElementById("log").textContent += link.getAttribute("href") + " ";
		});
	</script>`;
const table = (...orders: Array<[string, string]>) => `<table>${orders.map(([order, customer]) => `<tr><td>${order}</td><td>${customer}</td><td><a href="/orders/${order}">Open</a></td></tr>`).join("")}</table>`;
const boxes = (...orders: Array<[string, string]>) => orders.map(([order, customer]) => `<div class="row"><span>${order}</span><span>${customer}</span><a href="/orders/${order}">Open</a></div>`).join("");

const change = (shop: Shop, html: string) => shop.page.evaluate((to) => {
	document.getElementById("list")!.innerHTML = to;
}, html);
const opened = (shop: Shop) => shop.page.locator("#log").innerText();
const press = (shop: Shop, target: string, snapshotId: string) => shop.ask({op: "act", target, snapshotId, args: {op: "open"}});

for (const [name, draw] of [["a table", table], ["rows made of plain boxes", boxes]] as const) {
	test(`${name}: a button keeps its id while its record is there, wherever that is drawn`, async ({open}) => {
		const shop = await open(list(draw(["1041", "Ana"], ["1042", "Bruno"])));
		const first = await shop.look();
		const bruno = idOf(first, "Open", "Bruno");
		expect(bruno).toMatch(/^[a-z2-7]{8}$/u);
		expect(idOf(first, "Open", "Ana")).not.toBe(bruno);

		await change(shop, draw(["1043", "Carla"], ["1042", "Bruno"], ["1041", "Ana"]));
		expect(idOf(await shop.look(), "Open", "Bruno")).toBe(bruno);
		expect(await press(shop, bruno, first.snapshotId)).toMatchObject({ok: true});
		expect(await opened(shop)).toBe("/orders/1042");
	});

	test(`${name}: another record drawn into the same element is another thing`, async ({open}) => {
		const shop = await open(list(draw(["1041", "Ana"], ["1042", "Bruno"])));
		const first = await shop.look();
		const ana = idOf(first, "Open", "Ana");
		// What a list does that reuses its rows, or numbers them by their place: the elements stay, their words change.
		await shop.page.evaluate(() => {
			const [link] = document.querySelectorAll("#list a");
			const walker = document.createTreeWalker(document.getElementById("list")!, NodeFilter.SHOW_TEXT);
			for (let node = walker.nextNode(); node; node = walker.nextNode()) {
				if (node.nodeValue === "1041") node.nodeValue = "1099";
				if (node.nodeValue === "Ana") node.nodeValue = "Zeca";
			}
			link!.setAttribute("href", "/orders/1099");
		});
		expect(await press(shop, ana, first.snapshotId)).toMatchObject({ok: false, error: "unknown_target"});
		expect(await opened(shop)).toBe("");
		expect(idOf(await shop.look(), "Open", "Zeca")).not.toBe(ana);
	});
}

const same = (n: string) => `<tr><td>1041</td><td>Ana</td><td><button type="button" data-index="${n}" onclick="log.textContent += this.dataset.index + ' '">Details</button></td></tr>`;

test("of two that look the same in everything, only the very one that was read is used", async ({open}) => {
	const shop = await open(list(`<table>${same("a")}${same("b")}</table>`));
	const first = await shop.look();
	const ids = first.elements.map((element) => element.id);
	expect(ids[0]).not.toBe(ids[1]);
	const use = (target: string, snapshotId = first.snapshotId) => shop.ask({op: "act", target, snapshotId, args: {op: "click", confirmed: true}});
	expect(await use(ids[1]!)).toMatchObject({ok: true});
	expect(await opened(shop)).toBe("b");
	expect((await shop.look()).elements.map((element) => element.id)).toEqual(ids);
	// The first one goes, and nobody can say of which of the two an id was: neither passes to the one that is left, whatever was read since.
	await shop.page.evaluate(() => document.querySelector("#list tr")!.remove());
	const now = await shop.look();
	for (const id of ids) expect(await use(id, now.snapshotId)).toMatchObject({ok: false, error: "unknown_target"});
	expect(await opened(shop)).toBe("b");
	expect(ids).not.toContain(now.elements[0]!.id);
	// Nor after a new drawing, or once there are two again.
	await change(shop, `<table>${same("a")}${same("c")}</table>`);
	expect((await shop.look()).elements.some(({id}) => ids.includes(id))).toBe(false);
});

test("one that gets a look-alike before it is not mistaken for that", async ({open}) => {
	const shop = await open(list(`<table>${same("a")}</table>`));
	const first = await shop.look();
	await shop.page.evaluate((row) => document.querySelector("#list tr")!.insertAdjacentHTML("beforebegin", row), same("other"));
	expect(await shop.ask({op: "act", target: first.elements[0]!.id, snapshotId: first.snapshotId, args: {op: "click", confirmed: true}})).toMatchObject({ok: false, error: "unknown_target"});
	expect(await opened(shop)).toBe("");
});

test("links of one name in one place are told apart by where they lead", async ({open}) => {
	const shop = await open(list(`<p>Lantern: <a href="/orders/1">Open</a> <a href="/orders/2">Open</a></p>`));
	const first = await shop.look();
	const [one, two] = first.elements.map(({id}) => id);
	expect(one).toMatch(/^[a-z2-7]{8}$/u);
	expect(two).toMatch(/^[a-z2-7]{8}$/u);
	await change(shop, `<p>Lantern: <a href="/orders/2">Open</a></p>`);
	expect(await press(shop, one!, first.snapshotId)).toMatchObject({ok: false, error: "unknown_target"});
	expect(await press(shop, two!, first.snapshotId)).toMatchObject({ok: true});
	expect(await opened(shop)).toBe("/orders/2");
});

test("a menu's links keep their ids on every screen, and while a number beside one changes", async ({open}) => {
	const shop = await open(`<nav><ul><li><a href="/a">Orders</a></li><li><a href="/b">Inbox <b id="n">3</b></a></li><li><a href="/c">Settings</a><span id="news">1</span></li></ul></nav><main><h1 id="title">Orders</h1><p id="words">Two.</p></main>`);
	const before = await shop.look();
	await shop.page.evaluate(() => {
		document.getElementById("title")!.textContent = "Settings";
		document.getElementById("words")!.textContent = "Another screen, with other words.";
		document.getElementById("n")!.textContent = "4";
	});
	const after = await shop.look();
	expect(idOf(after, "Orders")).toBe(idOf(before, "Orders"));
	expect(idOf(after, "Settings")).toBe(idOf(before, "Settings"));
});

test("an id is the same after a reload, and another in another tab", async ({open, page, context}) => {
	const shop = await open(list(table(["1041", "Ana"])));
	const id = idOf(await shop.look(), "Open");
	await page.reload();
	await page.waitForFunction(() => (window.frames as unknown as Record<string, {heard?: unknown[]}>).chat?.heard?.length);
	expect(idOf(await shop.look(), "Open")).toBe(id);
	// Its words can't be guessed from it: each tab makes ids of its own.
	const other = await context.newPage();
	await other.route(`${SITE}/**`, (route) => route.fulfill({contentType: "text/html", body: "<p>x</p>"}));
	await other.goto(`${SITE}/`);
	expect(await other.evaluate(() => sessionStorage.getItem("autotalk-page-salt"))).toBeNull();
});

test("a field keeps its id while the words around it change", async ({open}) => {
	const shop = await open(`<main><h1>New discount</h1><form>
		<div><label for="code">Code</label><input id="code"><small id="count">0 of 20</small></div>
		<table>
			<tr><th>Product</th><th>Size</th><th>Quantity</th><th>Total</th></tr>
			<tr><td>Lantern</td><td>Small</td><td><input id="q1" aria-label="Quantity"></td><td id="t1">$0</td></tr>
			<tr><td>Lantern</td><td>Large</td><td><input id="q2" aria-label="Quantity"></td><td id="t2">$0</td></tr>
		</table></form></main>`);
	const before = await shop.look();
	const ids = [idOf(before, "Code"), idOf(before, "Quantity", "Small"), idOf(before, "Quantity", "Large")];
	expect(new Set(ids).size).toBe(3);
	await shop.page.evaluate(() => {
		document.getElementById("count")!.textContent = "8 of 20";
		document.getElementById("t1")!.textContent = "$60";
	});
	const after = await shop.look();
	expect([idOf(after, "Code"), idOf(after, "Quantity", "Small"), idOf(after, "Quantity", "Large")]).toEqual(ids);
});

test("the page's own name for a thing is its id, where one thing alone has it", async ({open}) => {
	const shop = await open(`<nav><a href="/integrations" data-guide="nav-integrations">Integrations</a></nav>
		<main>
			<a href="/a" data-guide="twice">A</a><a href="/b" data-guide="twice">B</a><a href="/c" data-guide="Not an id">C</a><a href="/d" data-guide="save">D</a>
			<ul><li>Ana <a href="/e" data-guide="in-a-row">E</a></li></ul>
			<a href="/f" data-guide="half-hidden">F</a><a href="/g" data-guide="half-hidden" hidden>G</a>
			<button type="button" id="save">Save</button>
		</main>`, "{}", `agent.registerElement("save", document.getElementById("save"), {label: "Save", ops: ["click"], risk: "confirm"})`);
	const snapshot = await shop.look();
	const id = (label: string) => idOf(snapshot, label);
	expect(id("Integrations")).toBe("nav-integrations");
	expect(id("F")).toBe("half-hidden");
	for (const label of ["A", "B", "C", "D", "E"]) expect(id(label), label).toMatch(/^[a-z2-7]{8}$/u);
	expect(elementOf(snapshot, "Save")).toMatchObject({id: "save", risk: "confirm"});
});

test("the same button of other records is of one kind, another button, section or screen of another", async ({open}) => {
	const rows = `<table><tr><td>Ana</td><td><button type="button">Details</button><button type="button">Copy</button></td></tr><tr><td>Bruno</td><td><button type="button">Details</button></td></tr></table>`;
	const shop = await open({"/": `<main><h1>Orders</h1>${rows}<h2>Old</h2><button type="button">Details</button></main>`});
	const kinds = async () => {
		const snapshot = await shop.look();
		return {ana: elementOf(snapshot, "Details", "Ana").kind, bruno: elementOf(snapshot, "Details", "Bruno").kind, copy: elementOf(snapshot, "Copy", "Ana").kind, old: snapshot.elements.filter((element) => element.label === "Details").at(-1)!.kind};
	};
	const {ana, bruno, copy, old} = await kinds();
	expect(ana).toMatch(/^b_[a-z2-7]{8}$/u);
	expect(bruno).toBe(ana);
	expect(new Set([ana, copy, old]).size).toBe(3);
	// On another record's page it is another button, that has to be asked about again; what follows the path is no other page.
	const at = async (path: string) => {
		await shop.page.evaluate((to) => history.replaceState(null, "", to), path);
		return (await kinds()).ana;
	};
	const order = await at("/orders/1041");
	expect(await at("/orders/1041?tab=notes")).toBe(order);
	expect(await at("/orders/1042")).not.toBe(order);
});

test("a clock beside a button is no other place, once it was seen to run; a number that only changes is", async ({open}) => {
	const shop = await open(`<main><h1>Session</h1><p>Expires in <b id="left">59</b> s</p><button type="button">Stay signed in</button></main>`, "{}",
		`window.tick = setInterval(() => { left.textContent = Number(left.textContent) - 1; }, 1000)`);
	const id = async () => idOf(await shop.look(), "Stay signed in");
	for (let i = 0; i < 3; i += 1) {
		await id();
		await shop.page.waitForTimeout(1500);
	}
	const steady = await id();
	await shop.page.waitForTimeout(1500);
	expect(await id()).toBe(steady);
	expect(await shop.use("Stay signed in", {op: "click", confirmed: true})).toMatchObject({ok: true});
	// It stops, and says another record's number at once: that is no clock.
	await shop.page.evaluate(() => { clearInterval((window as unknown as {tick: number}).tick); document.getElementById("left")!.textContent = "1042"; });
	expect(await id()).not.toBe(steady);
});

test("how long ago something was is no other record a minute later, and how many there are is no other list", async ({open}) => {
	const shop = await open(`<main><h1>Orders (3)</h1><ul><li>Ana <time>5 minutes ago</time> <button type="button">Details</button></li><li>Bia <time>há 2 h</time> <button type="button">Details</button></li></ul></main>`);
	const before = await shop.look();
	expect(before.page!.places).toEqual(["Ana", "Bia"]);
	await shop.page.evaluate(() => {
		document.querySelector("h1")!.textContent = "Orders (4)";
		[...document.querySelectorAll("time")].forEach((time, i) => { time.textContent = ["6 minutes ago", "há 3 h"][i]!; });
	});
	const after = await shop.look();
	expect(after.elements.map(({id}) => id)).toEqual(before.elements.map(({id}) => id));
	expect(after.elements.map(({kind}) => kind)).toEqual(before.elements.map(({kind}) => kind));
});

test("who pays says yes to a sum: another one, wherever it stands, is another button; a save doesn't mind", async ({open}) => {
	const words = "Check the order before you go on. ".repeat(14);
	const shop = await open(`<main><h1>Order</h1><p id="t">Total $10.00</p><p>${words}</p><form><label>Note <input></label><button>Pay now</button><button type="submit">Save</button></form></main>`);
	const ids = async () => {
		const snapshot = await shop.look();
		return [idOf(snapshot, "Pay now"), idOf(snapshot, "Save")];
	};
	const [pay, save] = await ids();
	await shop.page.evaluate(() => { document.getElementById("t")!.textContent = "Total $90,000.00"; });
	const now = await ids();
	expect(now[0]).not.toBe(pay);
	expect(now[1]).toBe(save);
});

test("what an id alone doesn't say of its record goes with it: for a field, and for the page's own name of a button", async ({open}) => {
	const shop = await open(`<main><section><h2 id="t">Invoice 11/2026</h2><p id="who">Ana Souza</p><label>Note <input id="n"></label> <span id="sum">$10.00</span> <button type="button" data-guide="approve">Approve</button></section></main>`);
	const same = async () => (await shop.look()).elements.map(({label, same: token}) => [label, token] as const);
	const before = await same();
	expect(before.map(([label]) => label)).toEqual(["Note", "Approve"]);
	for (const [, token] of before) expect(token).toMatch(/^[a-z2-7]{8}$/u);
	const change = (id: string, text: string) => shop.page.evaluate(([where, words]) => { document.getElementById(where)!.textContent = words; }, [id, text] as const);
	await change("sum", "$60.00");
	expect((await same())[0]).toEqual(before[0]);
	await change("who", "Bruno Lima");
	const other = await same();
	for (const i of [0, 1]) expect(other[i]![1]).not.toBe(before[i]![1]);
});

test("a message is no part of a record, but where nothing else stands beside a button it says what that is for", async ({open}) => {
	const shop = await open(`<main><h1>Queue</h1><ul><li>Ana <span role="status" id="s"></span><button type="button">Remove</button></li></ul><section><p aria-live="polite" id="t">Ticket 5, Ana</p><button type="button">Delete</button></section></main>`);
	const ids = async () => (await shop.look()).elements.map(({id}) => id);
	const [remove, del] = await ids();
	await shop.page.evaluate(() => { document.getElementById("s")!.textContent = "Synced"; document.getElementById("t")!.textContent = "Ticket 6, Bruno"; });
	const now = await ids();
	expect(now[0]).toBe(remove);
	expect(now[1]).not.toBe(del);
});

test("a card names the group its row is in: a row above, a cell it shares, the term before a description", async ({open}) => {
	const shop = await open(`<main><h1>Orders</h1><table>${["Ana", "Bia"].map((name) => `<tr><th colspan="2">Order of ${name}</th></tr><tr><td>Lantern</td><td><button type="button">Remove</button></td></tr>`).join("")}</table>
		<table>${["Caio", "Davi"].map((name) => `<tr><td rowspan="2">${name}</td><td>Candle</td></tr><tr><td>Lantern</td><td><button type="button">Refund</button></td></tr>`).join("")}</table>
		<dl>${["Eva", "Gil"].map((name) => `<dt>${name}</dt><dd><button type="button">Delete</button></dd>`).join("")}<dt data-agent-redact>SECRET</dt><dd><button type="button">Delete</button></dd></dl></main>`);
	const {elements, page} = await shop.look();
	const places = (label: string) => elements.filter((element) => element.label === label).map(({at}) => page!.places[at!] ?? "");
	expect(places("Remove")).toEqual(["Order of Ana | Lantern", "Order of Bia | Lantern"]);
	expect(places("Refund")).toEqual(["Caio | Lantern", "Davi | Lantern"]);
	expect(places("Delete").slice(0, 2)).toEqual(["Eva", "Gil"]);
	expect(JSON.stringify([elements, page])).not.toContain("SECRET");
});

test("fields of one row are filled in together; one whose row is another record by then is left alone", async ({open}) => {
	const row = (name: string, note: string) => `<tr><td>${name}</td><td><input aria-label="Quantity"></td><td><input aria-label="Price"></td><td>${note}</td></tr>`;
	const shop = await open(`<main><h1>Items</h1><input aria-label="Find" id="find"><table id="list">${row("Lantern", "Order 7")}${row("Candle", "Order 7")}</table></main>`, "{}", `
		const find = document.getElementById("find"); find.addEventListener("input", () => { document.querySelectorAll("#list td:last-child").forEach((cell) => { cell.textContent = "Order " + find.value; }); })`);
	const snapshot = await shop.look();
	const fill = (...fields: Array<[string, string]>) => shop.ask({op: "fill", snapshotId: snapshot.snapshotId, args: {fields: fields.map(([label, value]) => ({target: idOf(snapshot, label), value}))}});
	expect(await fill(["Quantity", "3"], ["Price", "4"])).toMatchObject({ok: true});
	expect(await fill(["Find", "8"], ["Quantity", "5"])).toMatchObject({ok: false, error: "stale_snapshot"});
	expect(await shop.page.locator("[aria-label=Quantity]").first().inputValue()).toBe("3");
});

test("what can do harm is told by the long text it stands over, also where a word or two stand beside it", async ({open}) => {
	const letter = (name: string) => `${name}: ${"She asked twice where the parcel is and wants it before the holidays. ".repeat(8)}`;
	const shop = await open(`<main><h1>Inbox</h1><div class="bar">Actions <button type="button">Delete</button></div><p id="text">${letter("Ana")}</p><ul id="list"><li>One</li></ul></main>`);
	const id = async () => idOf(await shop.look(), "Delete");
	const ana = await id();
	await shop.page.evaluate(() => { document.getElementById("list")!.insertAdjacentHTML("beforeend", "<li>Two</li>"); });
	expect(await id()).toBe(ana);
	await shop.page.evaluate((words) => { document.getElementById("text")!.textContent = words; }, letter("Bia"));
	expect(await id()).not.toBe(ana);
});

test("a group is named by what a reading says of it: nothing hidden, private or kept back; the details that open below a row name no other", async ({open}) => {
	const row = (n: number) => `<tr><td>#104${n}</td><td>Item</td><td><button type="button">Delete</button></td></tr>`;
	for (const [head, setup] of [
		[`<tr aria-hidden="true"><th colspan="3">SECRET</th></tr>`, ""], [`<tr style="opacity:0"><th colspan="3">SECRET</th></tr>`, ""], [`<tr><th colspan="3"><b data-agent-redact>SECRET</b></th></tr>`, ""],
		[`<tr><th colspan="3"><span id="kept">SECRET</span></th></tr>`, `agent.registerRegion("groups", {label: "Group", rows: () => [{key: "1", cells: ["Group 1"]}]}, document.getElementById("kept"));`],
	] as const) {
		const shop = await open(`<main><h1>Orders</h1><table>${head}${row(1)}${row(2)}</table></main>`, "{}", setup);
		const {elements, page} = await shop.look();
		expect(elements.filter(({label}) => label === "Delete").map(({at}) => page!.places[at!])).toEqual(["#1041 | Item", "#1042 | Item"]);
		expect(JSON.stringify([elements, page])).not.toContain("SECRET");
	}
	const details = await open(`<main><h1>Orders</h1><table>${row(1)}<tr><td colspan="3">Details: Ana Souza, $90</td></tr>${row(2)}</table></main>`);
	const {elements, page} = await details.look();
	expect(elements.map(({at}) => page!.places[at!])).toEqual(["#1041 | Item", "#1042 | Item"]);
});

test("a yes is for what the card said: a sum, a count or a name that is another by then is told, a clock is not", async ({open}) => {
	for (const [html, next, isSame] of [
		[`<form><p id="t">Total $10</p><button>Confirm</button></form>`, "Total $90,000", false],
		[`<form><p id="t">3 orders selected</p><button>Delete</button></form>`, "300 orders selected", false],
		[`<ul><li>Refund of <output id="t">Ana, $10</output> <button type="button">Delete</button></li></ul>`, "Bia, $90", false],
		[`<table><tr><th colspan="2" id="t">Batch A $10</th></tr><tr><td>Item</td><td><button type="button">Approve</button></td></tr></table>`, "Batch A $90", false],
		[`<ul><li>Ana, added <span id="t">2 minutes ago</span> <button type="button">Delete</button></li></ul>`, "3 minutes ago", true],
	] as const) {
		const shop = await open(`<main><h1>Page</h1>${html}</main>`);
		const button = (snapshot: Awaited<ReturnType<typeof shop.look>>) => snapshot.elements.find(({role}) => role === "button")!;
		const first = await shop.look();
		await shop.page.evaluate((words) => { document.getElementById("t")!.textContent = words; }, next);
		const second = await shop.look();
		const {id, same} = button(first);
		expect(button(second).id === id && button(second).same === same, html).toBe(isSame);
		expect(await shop.ask({op: "act", target: id, snapshotId: first.snapshotId, args: {op: "click", confirmed: true}}), html).toMatchObject({ok: isSame});
	}
	const held = await open(`<main><h1>Seats</h1><p>Held for <b id="left">9:59</b></p><button type="button">Confirm</button></main>`, "{}", `let left = 599; setInterval(() => { left -= 1; document.getElementById("left").textContent = Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0"); }, 1000)`);
	await held.look();
	await held.page.waitForTimeout(1500);
	const {id, same} = (await held.look()).elements[0]!;
	await held.page.waitForTimeout(1500);
	expect((await held.look()).elements[0]).toMatchObject({id, same});
});

test("a button in a table of prices is told, and named, by its column", async ({open}) => {
	const shop = await open(`<main><h1>Plans</h1><table><tr><th></th><th>Basic</th><th>Pro</th></tr><tr><td>Price</td><td class="p">$10</td><td class="p">$20</td></tr><tr><td></td>${"<td><button type=\"button\">Buy</button></td>".repeat(2)}</tr></table></main>`);
	const [basic, pro] = (await shop.look()).elements;
	const {places} = (await shop.look()).page!;
	expect([basic, pro].map((one) => places[one!.at!])).toEqual(["Basic | $10", "Pro | $20"]);
	await shop.page.evaluate(() => { document.querySelectorAll(".p")[1]!.textContent = "$200"; });
	const now = (await shop.look()).elements;
	expect(now[0]!.id).toBe(basic!.id);
	expect(now[1]!.id).not.toBe(pro!.id);
});

test("a toolbar that follows the mouse is another one over another row; one at an edge of the window stays the same in a smaller one", async ({open}) => {
	const shop = await open(`<main><h1>Messages</h1><div style="position:relative"><ul id="list"><li>Ana</li><li>Bia</li></ul><div id="bar" style="position:absolute;right:300px;top:0"><button type="button">Delete</button></div></div></main>
		<div style="position:fixed;right:20px;bottom:20px"><button type="button">Send all</button></div>`);
	const before = await shop.look();
	await shop.page.evaluate(() => { document.getElementById("bar")!.style.top = "18px"; });
	await shop.page.setViewportSize({width: 900, height: 500});
	const after = await shop.look();
	expect(idOf(after, "Delete")).not.toBe(idOf(before, "Delete"));
	expect(idOf(after, "Send all")).toBe(idOf(before, "Send all"));
});

test("a picture that loads once it is scrolled to, and a part that is folded open change nothing", async ({open}) => {
	const shop = await open(`<main><h1>Campaign</h1><ul><li><img alt="" src="data:," data-src="/p/1.jpg" id="late"> Lantern <button type="button">Delete</button></li></ul>
		<details><summary>What is in it</summary><p>A lantern</p></details><p>Winter</p><button type="button">Send</button>
		<div class="bar">Actions <button type="button">Publish</button></div><p>${"Words about the campaign and what it is for. ".repeat(12)}</p><div id="feed"><div class="item">Ana came by</div><div class="item">Bia came by</div></div></main>`);
	const labels = ["Delete", "Send", "Publish"];
	const told = async () => {
		const {elements} = await shop.look();
		return labels.map((label) => { const {id, same} = elements.find((element) => element.label === label)!; return `${id} ${same}`; });
	};
	const first = await told();
	await shop.page.evaluate(() => { const late = document.getElementById("late")!; late.setAttribute("src", late.dataset.src!); late.removeAttribute("data-src"); });
	await shop.page.locator("summary").click();
	expect(await told()).toEqual(first);
	// What else stands there still counts.
	await shop.page.evaluate(() => { document.querySelector("main > p:nth-of-type(2)")!.textContent = "Another campaign. ".repeat(30); });
	expect((await told())[2]).not.toBe(first[2]);
});

test("a link with the address that all have is not pressed for another record", async ({open}) => {
	const card = (name: string) => `<div class="card"><span>${name}</span> <a href="/edit">Edit</a></div>`;
	const shop = await open(`<main><h1>Customers</h1><div id="list">${["Ana", "Bia", "Caio"].map(card).join("")}</div><p id="log"></p></main>`, "{}", `list.addEventListener("click", (event) => { const link = event.target.closest("a"); if (link) { event.preventDefault(); log.textContent += link.previousElementSibling.textContent; } })`);
	const first = await shop.look();
	await shop.page.evaluate(() => document.querySelector(".card")!.remove());
	const open_ = (target: string) => shop.ask({op: "act", target, snapshotId: first.snapshotId, args: {op: "open"}});
	expect(await open_(first.elements[0]!.id)).toMatchObject({ok: false, error: "unknown_target"});
	expect(await open_(first.elements[1]!.id)).toMatchObject({ok: true});
	expect(await shop.page.locator("#log").innerText()).toBe("Bia");
});

test("a button for all, or for a group, is never named after the row above it", async ({open}) => {
	const row = (name: string) => `<tr><td>#1041</td><td>${name}</td><td><button type="button">Open</button></td></tr>`;
	const all = (words: string) => `<tr><td colspan="3">${words} <button type="button">Delete</button></td></tr>`;
	for (const [html, places] of [
		[`${row("Ana")}${row("Bia")}${all("All 2 orders")}`, ["All 2 orders"]], [`${row("Ana")}${row("Bia")}${all("")}`, ["#1041 | Ana | #1041 | Bia"]],
		[`${all("Group A")}${row("Ana")}${all("Group B")}${row("Bia")}`, ["Group A", "Group B"]],
	] as const) {
		const shop = await open(`<main><h1>Orders</h1><table>${html}</table></main>`);
		const {elements, page} = await shop.look();
		expect(elements.filter(({label}) => label === "Delete").map(({at}) => page!.places[at!] ?? ""), html).toEqual(places);
	}
});

test("in a table of prices a cell can reach over several rows", async ({open}) => {
	const buy = `<td><button type="button">Buy</button></td>`;
	for (const [html, places] of [
		[`<tr><th rowspan="3">Plans</th><th>Basic</th><th>Pro</th></tr><tr><td>$10</td><td>$90</td></tr><tr>${buy}${buy}</tr>`, ["Plans | Basic | $10", "Plans | Pro | $90"]],
		[`<tr><td rowspan="2"></td><th>Basic</th><th>Pro</th></tr><tr><td>$10</td><td>$90</td></tr><tr><td>Users</td><td>1</td><td>5</td></tr><tr><td></td>${buy}${buy}</tr>`, ["Basic | $10 | 1", "Pro | $90 | 5"]],
		[`<tr><th></th><th colspan="2">Basic</th></tr><tr><td></td><td>Monthly</td><td>Yearly</td></tr><tr><td></td>${buy}${buy}</tr>`, ["Basic | Monthly", "Basic | Yearly"]],
	] as const) {
		const shop = await open(`<main><h1>Plans</h1><table>${html}</table></main>`);
		const {elements, page} = await shop.look();
		expect(elements.map(({at}) => page!.places[at!]), html).toEqual(places);
	}
});

test("a sum in a part that can be folded counts, open or not; folding it changes nothing", async ({open}) => {
	const shop = await open(`<main><h1>Order</h1><form><details open><summary>What is in it</summary><p id="t">Total $10</p></details><button>Confirm</button></form></main>`);
	const same = async () => (await shop.look()).elements.find(({label}) => label === "Confirm")!.same;
	const first = await same();
	await shop.page.locator("summary").click();
	expect(await same()).toBe(first);
	await shop.page.evaluate(() => { document.getElementById("t")!.textContent = "Total $90,000"; });
	expect(await same()).not.toBe(first);
	await shop.page.locator("summary").click();
	expect(await same()).not.toBe(first);
});

test("a button that is called after its row is not told by the rows above it", async ({open}) => {
	const row = (name: string, state = "new") => `<tr><td>${name}</td><td>${state}</td><td><button type="button">Cancel the order of ${name}</button></td></tr>`;
	const shop = await open(`<main><h1>Orders</h1><table id="list">${row("Ana")}${row("Bia")}${row("Caio")}</table></main>`);
	const last = async () => (await shop.look()).elements.at(-1)!.id;
	const first = await last();
	for (const html of [row("Davi") + row("Ana") + row("Bia") + row("Caio"), row("Bia") + row("Caio"), row("Ana", "sent") + row("Bia") + row("Caio")]) {
		await shop.page.evaluate((markup) => { document.getElementById("list")!.innerHTML = markup; }, html);
		expect(await last()).toBe(first);
	}
});

const items = `<tr><td>Lantern</td><td>2</td><td>$60</td><td><button type="button">Remove</button></td></tr><tr><td>Candle</td><td>1</td><td>$5</td><td><button type="button">Remove</button></td></tr>`;
const settings = `<ul><li>Opening hours <button type="button">Change hours</button></li><li>Removes the store and all of its orders <button type="button">Delete store</button></li><li>Removes this customer for good <button type="button">Delete customer</button></li><li>Removes all invoices <button type="button">Delete invoices</button></li></ul>`;
const plans = (one: string, other: string) => `<div class="plan"><b>Monthly</b> <button type="button">${one}</button></div><div class="plan"><b>Yearly</b> <button type="button">${other}</button></div><p>Total <span id="sum">$50</span></p>`;
for (const [what, label, html, change] of [
	["the row of an order, in the columns of its lines, names them", "Remove", `<table><tr><td id="who">Order of Ana</td><td>12 Nov</td><td>$65</td><td></td></tr>${items}</table>`, "words"],
	["it does so with a button of its own", "Remove", `<table><tr><td id="who">Order of Ana</td><td>12 Nov</td><td>$65</td><td><button type="button">Print</button></td></tr>${items}</table>`, "words"],
	["a setting in a list says nothing of the store that is chosen above", "Delete store", `<select id="chosen"><option>Downtown</option><option>Airport</option></select>${settings}`, "choice"],
	["nor of the customer, where the next one is called alike", "Delete customer", `<select id="chosen"><option>Ana</option><option>Bia</option></select>${settings}`, "choice"],
	["nor do cards that look alike", "Block", `<ul>${["Ana", "Bruno"].map((name) => `<li><button type="button">${name}</button></li>`).join("")}</ul><select id="chosen"><option>Ana</option><option>Bruno</option></select>${["Access", "Payments"].map((what) => `<div class="card"><h3>${what}</h3><p>With a password</p><button type="button">Block</button></div>`).join("")}`, "choice"],
	["the page's title counts above the headings of its cards", "Block", `<h1 id="who">Ana Souza</h1>${["Access", "Payments"].map((what) => `<div class="card"><h3>${what}</h3><p>With a password</p><button type="button">Block</button></div>`).join("")}`, "words"],
	["who pays says yes to the sum below the plans", "Buy", plans("Buy", "Buy"), "sum"],
	["also where each button has the name of its plan", "Buy monthly", plans("Buy monthly", "Buy yearly"), "sum"],
] as const) {
	test(`of what a row doesn't say, another one is another thing: ${what}`, async ({open}) => {
		const shop = await open(`<main><h1>Shop</h1>${html}</main>`);
		const told = async () => { const {id, same} = (await shop.look()).elements.find((element) => element.label === label)!; return `${id} ${same}`; };
		const first = await told();
		if (change === "choice") await shop.page.locator("#chosen").selectOption({index: 1});
		else await shop.page.evaluate(([id, words]) => { document.getElementById(id!)!.textContent = words!; }, change === "sum" ? ["sum", "$900"] : ["who", "Order of Bia"]);
		expect(await told()).not.toBe(first);
	});
}

test("a yes for a row is for the store that was chosen above the list; a press on another row of it is nothing else", async ({open}) => {
	const apps = ["Calendar", "Chat", "Mail"].map((name) => `<li><span>${name}</span> <button type="button">Details</button> <button type="button">Disconnect</button></li>`).join("");
	const shop = await open(`<header><select id="store" aria-label="Store"><option>Downtown</option><option>Airport</option></select></header><main><h1>Apps</h1><ul>${apps}</ul></main>`);
	const told = async () => { const {id, same} = (await shop.look()).elements.find(({label}) => label === "Disconnect")!; return {id, same}; };
	const first = await told();
	await shop.page.getByRole("button", {name: "Details"}).nth(1).click();
	expect(await told()).toEqual(first);
	await shop.page.locator("#store").selectOption("Airport");
	const other = await told();
	expect(other.id).toBe(first.id);
	expect(other.same).not.toBe(first.same);
});

const choose = `<select id="store" aria-label="Store"><option>Downtown</option><option>Airport</option></select>`;
const app = (name: string) => `<li>${name} <button type="button">Sync</button></li>`;
const member = (name: string) => `<tr><td>${name}</td><td><button type="button">Sync</button></td></tr>`;
for (const [where, html] of [
	["between two lists of one entry each", `${choose}<ul>${app("Calendar")}</ul><ul>${app("Chat")}</ul>`],
	["beside entries that stand right in the page", `${choose}${["Calendar", "Chat"].map((name) => `<article>${name} <button type="button">Sync</button></article>`).join("")}`],
	["above a table with one row and another with two", `${choose}<table>${member("Ana")}</table><table>${member("Bia")}${member("Caio")}</table>`],
	["in the list itself, in an entry of its own", `<ul><li>${choose}</li>${app("Calendar")}${app("Chat")}</ul>`],
] as const) {
	test(`a store that is chosen ${where} is no row of it, and counts at the press too`, async ({open}) => {
		const shop = await open(`<main><h1>Apps</h1>${html}</main>`);
		const first = await shop.look();
		const {id, same} = first.elements.find(({label}) => label === "Sync")!;
		await shop.page.locator("#store").selectOption("Airport");
		expect((await shop.look()).elements.find(({label}) => label === "Sync")!.same).not.toBe(same);
		expect(await shop.ask({op: "act", target: id, snapshotId: first.snapshotId, args: {op: "click", confirmed: true}})).toMatchObject({ok: false, error: "stale_snapshot"});
	});
}
