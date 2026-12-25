/** A menu or a dialog that a page draws at its end is about the record whose button opened it, though it doesn't say so. */
import {expect, idOf, test, written, type Shop} from "./harness.js";

const rows = ["Ana Souza", "Bia Lima"].map((name) => `<tr><td>${name}</td><td>12 Nov</td><td><button type="button" aria-haspopup="menu" data-of="${name}">⋮</button></td></tr>`).join("");
const page = `<main><h1>Customers</h1><table>${rows}</table><p>Deleted: <b id="log"></b></p></main><div id="end"></div>`;
/** Each press puts something at the end of the page, as component libraries do. `late`: a server is asked first. */
const script = (late = 0, linked = false) => `
	const draw = (html) => setTimeout(() => { end.innerHTML = html; }, ${late});
	document.addEventListener("click", ({target}) => {
		const {of, does} = target.dataset;
		if (of) {
			${linked ? `document.querySelectorAll("[data-of]").forEach((one) => one.removeAttribute("id")); target.id = "opener";` : ""}
			draw("<div role='menu' ${linked ? "aria-labelledby='opener'" : ""}><div role='menuitem'>Edit</div><div role='menuitem' data-does='ask' data-for='" + of + "'>Delete…</div></div>");
		}
		if (does === "ask") draw("<div role='alertdialog' aria-label='Are you sure?'><button data-does='it' data-for='" + target.dataset.for + "'>Delete</button><button data-does='no'>Keep</button></div>");
		if (does === "it") { log.textContent += target.dataset.for + " "; end.innerHTML = ""; }
		if (does === "no") end.innerHTML = "";
	})`;
const press = (shop: Shop, of: string) => shop.page.locator(`[data-of="${of}"]`).click();
const whereIs = (snapshot: Awaited<ReturnType<Shop["look"]>>, label: string) => snapshot.page!.places[snapshot.elements.find((element) => element.label === label)!.at ?? -1] ?? "";

for (const [how, setup] of [["at once", script()], ["once a server answered", script(300)], ["and linked to its button", script(0, true)]] as const) {
	test(`a row's menu, opened ${how}: its place says whose it is, and what was read for one is not used for another`, async ({open}) => {
		const shop = await open(page, "{}", setup);
		expect(await shop.use("⋮", {op: "click"}, {on: "Ana"})).toMatchObject({ok: true});
		const ana = await shop.look();
		expect(whereIs(ana, "Delete…")).toMatch(/^Ana Souza \| 12 Nov(?: \| ⋮)?$/u);
		// The person opens another one meanwhile.
		await press(shop, "Bia Lima");
		await shop.page.waitForTimeout(1200);
		const bia = await shop.look();
		expect(whereIs(bia, "Delete…")).toMatch(/^Bia Lima \| 12 Nov(?: \| ⋮)?$/u);
		const use = (target: string) => shop.ask({op: "act", target, snapshotId: bia.snapshotId, args: {op: "click", confirmed: true}});
		expect(await use(idOf(ana, "Delete…"))).toMatchObject({ok: false, error: "unknown_target"});
		expect(await use(idOf(bia, "Delete…"))).toMatchObject({ok: true});
	});
}

test("the question that a menu's entry opens is about the same record, and another's is another", async ({open}) => {
	const shop = await open(page, "{}", script());
	const ask = async (name: string) => {
		await shop.use("⋮", {op: "click"}, {on: name});
		await shop.use("Delete…", {op: "click", confirmed: true});
		return shop.look();
	};
	const ana = await ask("Ana");
	expect(whereIs(ana, "Delete")).toBe("Ana Souza | 12 Nov | Are you sure?");
	await shop.use("Keep", {op: "click", confirmed: true});
	const bia = await ask("Bia");
	expect(await shop.ask({op: "act", target: idOf(ana, "Delete"), snapshotId: bia.snapshotId, args: {op: "click", confirmed: true}})).toMatchObject({ok: false, error: "unknown_target"});
	expect(await shop.page.locator("#log").innerText()).toBe("");
	expect(await shop.ask({op: "act", target: idOf(bia, "Delete"), snapshotId: bia.snapshotId, args: {op: "click", confirmed: true}})).toMatchObject({ok: true});
	expect(await shop.page.locator("#log").innerText()).toBe("Bia Lima");
});

test("one that no press opened is said to be about nothing, and one that is private stays so", async ({open}) => {
	const shop = await open(page.replace("<td>Ana Souza</td>", "<td data-agent-redact>Ana Souza</td>"), "{}", script());
	await press(shop, "Ana Souza");
	await shop.page.waitForTimeout(100);
	const ana = await shop.look();
	expect(whereIs(ana, "Delete…")).toBe("12 Nov");
	expect(JSON.stringify(ana)).not.toContain("Ana Souza");
	await shop.page.waitForTimeout(1500);
	await shop.page.evaluate(() => { document.getElementById("end")!.innerHTML = "<div role='dialog' aria-label='Your session ends soon'><button>Stay</button></div>"; });
	expect(whereIs(await shop.look(), "Stay")).toBe("Your session ends soon");
});

test("a list opened from a dialog that only says it is one, and drawn after it, is read with it; what is behind is not", async ({open}) => {
	const shop = await open(`<main><h1>Orders</h1><button type="button">New</button><div role="listbox"><div role="option">Behind</div></div></main>
		<div role="dialog" aria-modal="true" aria-label="New order" style="position:fixed;inset:40px"><button type="button" role="combobox" aria-expanded="true" aria-label="Store">Downtown</button></div>
		<div role="listbox"><div role="option">Airport</div><div role="option">Harbour</div></div>`);
	expect(written(await shop.look())).toEqual(["[Store]", "[Airport]", "[Harbour]"]);
	expect(await shop.use("Airport", {op: "click", confirmed: true})).toMatchObject({ok: true});
});

const names = ["#1041 Ana Souza", "#1042 Bruno Lima", "#1043 Carla Dias"];
const list = (attributes = "", extra = "") => `<main><h1>Orders</h1>${extra}<ul>${names.map((name) => `<li><span>${name}</span> <button type="button" class="more" ${attributes}>More</button></li>`).join("")}</ul><p id="log"></p></main>
	<div id="shared" role="menu" aria-label="Order" hidden style="position:fixed;top:300px;left:300px"><button type="button" id="del">Delete</button></div>`;
/** One menu for the whole list: it knows whose it is, and doesn't say so. */
const shared = (again: string) => `let current = ""; const menu = document.getElementById("shared");
	document.addEventListener("click", (event) => { const more = event.target.closest(".more"); if (more) { ${again} current = more.previousElementSibling.textContent; menu.hidden = false; } });
	document.getElementById("del").onclick = () => { log.textContent = "deleted " + current; };`;

for (const [how, attributes, again] of [["that stays open", "", ""], ["hidden and shown in one go", "", "menu.hidden = true;"], ["that every row says is its own", `aria-controls="shared"`, ""]] as const) {
	test(`one menu for all rows, ${how}: it is said to be of a row only while that is sure, and a yes for one is none for the next`, async ({open}) => {
		const shop = await open(list(attributes), "{}", shared(again));
		const press = async (n: number) => {
			await shop.page.locator(".more").nth(n).click();
			await shop.page.waitForTimeout(1200);
			return shop.look();
		};
		const first = await press(1);
		expect(whereIs(first, "Delete")).toBe("#1042 Bruno Lima | Order");
		const second = await press(2);
		expect(whereIs(second, "Delete")).toBe("Order");
		expect(await shop.ask({op: "act", target: idOf(first, "Delete"), snapshotId: second.snapshotId, args: {op: "click", confirmed: true}})).toMatchObject({ok: false, error: "unknown_target"});
		expect(await shop.page.locator("#log").innerText()).toBe("");
	});
}

test("a comment that claims the menu says nothing of it", async ({open}) => {
	const shop = await open(list("", `<div>Duplicate, ask to delete it <a href="#" aria-controls="shared" id="opener">thanks</a></div>`).replace(`aria-label="Order"`, `aria-labelledby="opener"`), "{}", shared(""));
	await shop.page.locator(".more").nth(1).click();
	await shop.page.waitForTimeout(100);
	expect(whereIs(await shop.look(), "Delete")).toMatch(/^#1042 Bruno Lima/u);
});

test("two rows pressed at once: nobody can say which of them a menu that comes late is of", async ({open}) => {
	const shop = await open(page, "{}", script(300));
	await press(shop, "Ana Souza");
	await press(shop, "Bia Lima");
	await shop.page.waitForTimeout(500);
	expect(whereIs(await shop.look(), "Delete…")).not.toMatch(/Ana|Bia/u);
});

test("a dialog that goes on to the next record is not of the first any more; a list opened in it leaves it as it is", async ({open}) => {
	const shop = await open(`<main><h1>Orders</h1><ul>${names.map((name) => `<li><span>${name}</span> <button type="button" class="more">Edit</button></li>`).join("")}</ul></main><div id="end"></div>`, "{}", `
		const draw = (text) => { document.getElementById("what").textContent = text; };
		document.addEventListener("click", ({target}) => {
			if (target.matches(".more")) { end.innerHTML = "<div role='dialog' aria-label='Order' style='position:fixed;inset:40px'><p id='what'></p><button id='store'>Store</button><button id='next'>Next</button><button>Delete</button></div>"; draw("Paid by card"); }
			if (target.id === "store") end.insertAdjacentHTML("beforeend", "<div role='listbox' id='stores' style='position:fixed;top:0;left:0;z-index:9'><div role='option'>Airport</div></div>");
			if (target.matches("[role=option]")) document.getElementById("stores").remove();
			if (target.id === "next") draw("Paid by transfer");
		})`);
	const go = async (selector: string) => {
		await shop.page.locator(selector).first().click();
		await shop.page.waitForTimeout(1200);
		return whereIs(await shop.look(), "Delete");
	};
	expect(await go(".more")).toMatch(/^#1041 Ana Souza/u);
	expect(await go("#store")).toMatch(/^#1041 Ana Souza/u);
	expect(await go("[role=option]")).toMatch(/^#1041 Ana Souza/u);
	expect(await go("#next")).not.toContain("Ana Souza");
});

test("a part that is private, or a list whose rows the page's code gives otherwise, leaves nothing in what its buttons open", async ({open}) => {
	const row = `<ul id="list"><li><span>SECRET Ana, positive</span> <button type="button" class="more">More</button></li></ul>`;
	const opens = `document.addEventListener("click", ({target}) => { if (target.matches(".more")) end.innerHTML = "<div role='menu' aria-label='Row'><button>Delete</button></div>"; })`;
	for (const [html, setup] of [
		[row.replace("<ul", "<ul data-agent-redact"), opens], [row, `${opens}; agent.registerRedaction(document.getElementById("list"))`],
		[row, `${opens}; agent.registerRegion("list", {label: "Exams", rows: () => [{key: "1", cells: ["Exam 1"]}]}, document.getElementById("list"))`],
	] as const) {
		const shop = await open(`<main><h1>Exams</h1>${html}</main><div id="end"></div>`, "{}", setup);
		await shop.page.locator(".more").click();
		await shop.page.waitForTimeout(100);
		const snapshot = await shop.look();
		expect(whereIs(snapshot, "Delete")).toBe("Row");
		expect(JSON.stringify(snapshot)).not.toContain("SECRET");
	}
});

/** Opens what belongs to Ana and reads it, then what belongs to Bia as a person does, and presses what was read for Ana. */
const lists = {
	buttons: `<table>${["Ana", "Bia"].map((id) => `<tr><td>${id} Souza</td><td><button type="button" data-of="${id}">Remove…</button></td></tr>`).join("")}</table>`,
	entries: `<ul>${["Ana", "Bia"].map((id) => `<li data-of="${id}" style="cursor:pointer">${id} Souza</li>`).join("")}</ul>`,
	names: `<ul>${["Ana", "Bia"].map((id) => `<li><button type="button" data-of="${id}">${id} Souza</button></li>`).join("")}</ul>`,
	nested: `<ul>${["Ana", "Bia"].map((id) => `<li>Order of ${id}<ul><li>Lantern <button type="button" data-of="${id}">Remove…</button></li></ul></li>`).join("")}</ul>`,
};
const question = (kind: string) => `end.innerHTML = "<div ${kind} style='position:fixed;top:300px;left:300px;background:#fff'><p>Sure?</p><button type='button' data-does='" + of + "'>Delete</button></div>";`;
const onPress = (draw: string) => `document.addEventListener("click", ({target}) => {
	if (target.dataset.does) { log.textContent += "deleted " + target.dataset.does; end.innerHTML = ""; return; }
	const of = target.closest("[data-of]")?.dataset.of;
	if (of) { ${draw} }
})`;
const DIALOG = "role='dialog' aria-label='Delete customer'";
for (const [how, list, setup, act, wait, place] of [
	["by an entry that is pressed itself", lists.entries, onPress(question(DIALOG)), "click", 100, "Ana Souza"],
	["by a button that is called like its record", lists.names, onPress(question(DIALOG)), "click", 100, ""],
	["by an entry inside an entry", lists.nested, onPress(question(DIALOG)), "click", 100, "Order of Ana"],
	["and doesn't say that it is a dialog", lists.buttons, onPress(question("class='modal'")), "click", 100, ""],
	["after a slow answer", lists.buttons, onPress(`setTimeout(() => { ${question(DIALOG)} }, 1500);`), "click", 1900, ""],
	["under the mouse", lists.buttons, `document.querySelectorAll("[data-of]").forEach((one) => one.addEventListener("mouseenter", () => { const {of} = one.dataset; ${question("role='menu'")} })); ${onPress("")}`, "hover", 100, ""],
] as const) {
	test(`a question that is opened ${how}: a yes for one record is none for the next, and it never names another`, async ({open}) => {
		const shop = await open(`<main><h1>Customers</h1>${list}<p><b id="log"></b></p></main><div id="end"></div>`, "{}", setup);
		const go = async (name: string) => {
			await shop.page.locator(`[data-of=${name}]`)[act]();
			await shop.page.waitForTimeout(wait);
			return shop.look();
		};
		const ana = await go("Ana");
		expect(whereIs(ana, "Delete")).toContain(place);
		expect(whereIs(ana, "Delete")).not.toContain("Bia");
		const bia = await go("Bia");
		expect(whereIs(bia, "Delete")).not.toContain("Ana");
		expect(await shop.ask({op: "act", target: idOf(ana, "Delete"), snapshotId: bia.snapshotId, args: {op: "click", confirmed: true}})).toMatchObject({ok: false, error: "unknown_target"});
		expect(await shop.page.locator("#log").innerText()).toBe("");
		expect(await shop.ask({op: "act", target: idOf(bia, "Delete"), snapshotId: bia.snapshotId, args: {op: "click", confirmed: true}})).toMatchObject({ok: true});
		expect(await shop.page.locator("#log").innerText()).toBe("deleted Bia");
	});
}

test("one `<dialog>` for all, closed and opened again, is of the record it was opened for last", async ({open}) => {
	const shop = await open(`<main><h1>Customers</h1>${lists.buttons}<p><b id="log"></b></p></main><dialog id="ask"><p>Sure?</p><button type="button" id="it">Delete</button><button type="button" id="no">Keep</button></dialog>`, "{}", `
		let current; document.addEventListener("click", ({target}) => { const {of} = target.dataset; if (of) { current = of; ask.showModal(); } if (target.id === "no") ask.close(); if (target.id === "it") { log.textContent = "deleted " + current; ask.close(); } })`);
	const go = async (name: string) => {
		await shop.page.locator(`[data-of=${name}]`).click();
		await shop.page.waitForTimeout(1200);
		return shop.look();
	};
	const ana = await go("Ana");
	expect(whereIs(ana, "Delete")).toBe("Ana Souza | Sure?");
	await shop.page.locator("#no").click();
	// Two presses right after each other: which of them opened it isn't sure.
	const soon = await go("Bia");
	expect(whereIs(soon, "Delete")).toBe("Sure?");
	await shop.page.locator("#no").click();
	await shop.page.waitForTimeout(1200);
	const bia = await go("Bia");
	expect(whereIs(bia, "Delete")).toBe("Bia Souza | Sure?");
	expect(idOf(bia, "Delete")).not.toBe(idOf(ana, "Delete"));
});

test("what no record tells apart is another thing once something else was pressed, chosen or ticked; typing and opening a part to look at it are nothing else", async ({open}) => {
	const shop = await open(`<header><input id="note" aria-label="Note"></header><main><h1>Inbox</h1><p id="who">Letter</p><button type="button">Delete</button><nav><a href="#2" id="next">Next</a></nav><label><input type="checkbox" id="read"> Read</label><select id="box"><option>Inbox</option><option>Sent</option></select><details><summary>More</summary><p>Sent by Ana</p></details><button id="turns" type="button">Slide</button></main>`);
	const id = async () => idOf(await shop.look(), "Delete");
	const first = await id();
	await shop.page.locator("#note").fill("later");
	await shop.page.locator("summary").click();
	// A page's own script that presses its own button.
	await shop.page.evaluate(() => document.getElementById("turns")!.click());
	expect(await id()).toBe(first);
	const seen = new Set([first]);
	for (const act of [() => shop.page.locator("#read").click(), () => shop.page.locator("#box").selectOption("Sent"), () => shop.page.locator("#next").click()]) {
		await act();
		seen.add(await id());
	}
	expect(seen.size).toBe(4);
});

const hall = (names: readonly string[], after: string) => `<main><h1>Orders</h1><ul id="list">${names.map((name) => `<li><span>${name}</span> <button type="button" class="more">More</button></li>`).join("")}</ul></main><div role="dialog" id="box" hidden style="position:fixed;top:300px;left:300px"><p id="what">Sure?</p><button type="button">Delete</button>${after}</div>`;

test("a slow dialog is not taken for the one of the next press, and a list drawn anew meanwhile doesn't change whose it is", async ({open}) => {
	const late = await open(hall(names, ""), "{}", `const box = document.getElementById("box"); document.addEventListener("click", ({target}) => { if (target.matches(".more")) setTimeout(() => { box.hidden = false; }, target.previousElementSibling.textContent.includes("1041") ? 1400 : 5000); })`);
	await late.page.locator(".more").first().click();
	await late.page.waitForTimeout(1120);
	await late.page.locator(".more").nth(2).click();
	await late.page.waitForTimeout(700);
	expect(whereIs(await late.look(), "Delete")).toBe("Sure?");

	// Nor when the next press opened something of its own.
	const between = await open(hall(names, ""), "{}", `const box = document.getElementById("box"); document.addEventListener("click", ({target}) => { if (!target.matches(".more")) return;
		if (target.previousElementSibling.textContent.includes("1041")) setTimeout(() => { box.hidden = false; }, 1500); else document.body.insertAdjacentHTML("beforeend", "<div role='menu'><button>Copy</button></div>"); })`);
	await between.page.locator(".more").first().click();
	await between.page.waitForTimeout(900);
	await between.page.locator(".more").nth(2).click();
	await between.page.waitForTimeout(1000);
	expect(whereIs(await between.look(), "Delete")).toBe("Sure?");

	const redrawn = await open(hall(names, ""), "{}", `const box = document.getElementById("box"); document.addEventListener("click", ({target}) => { if (!target.matches(".more")) return;
		setTimeout(() => { document.querySelectorAll("#list span").forEach((one, i, all) => { one.textContent = "#9" + i; }); }, 50); setTimeout(() => { box.hidden = false; }, 250); })`);
	await redrawn.page.locator(".more").nth(2).click();
	await redrawn.page.waitForTimeout(500);
	expect(whereIs(await redrawn.look(), "Delete")).toBe("#1043 Carla Dias | Sure?");
});

test("a dialog that goes on to the next record by a key, or shows another number, is not of the first any more", async ({open}) => {
	const shop = await open(hall(names, `<button type="button" id="next">Next</button>`), "{}", `const box = document.getElementById("box"), what = document.getElementById("what");
		document.addEventListener("click", ({target}) => { if (target.matches(".more")) { what.innerHTML = "Order <b>5</b>"; box.hidden = false; } if (target.id === "next") what.innerHTML = "Order <b>6</b>"; });
		document.addEventListener("keydown", ({key}) => { if (key === "ArrowRight") what.innerHTML = "Order <b>7</b>"; })`);
	await shop.page.locator(".more").first().click();
	await shop.page.waitForTimeout(200);
	expect(whereIs(await shop.look(), "Delete")).toBe("#1041 Ana Souza | Order 5");
	await shop.page.locator("#next").click();
	expect(whereIs(await shop.look(), "Delete")).toBe("Order 6");
	await shop.page.evaluate(() => { document.getElementById("box")!.hidden = true; });
	await shop.page.waitForTimeout(4100);
	await shop.page.locator(".more").first().click();
	await shop.page.waitForTimeout(1200);
	expect(whereIs(await shop.look(), "Delete")).toBe("#1041 Ana Souza | Order 5");
	await shop.page.evaluate(() => (document.activeElement as HTMLElement).blur());
	await shop.page.keyboard.press("ArrowRight");
	expect(whereIs(await shop.look(), "Delete")).toBe("Order 7");
});

test("what is kept back in a row, or can't be seen, is not in what its button opens either", async ({open}) => {
	for (const [cell, setup] of [
		[`<span contenteditable="true" role="textbox" aria-label="Key" data-agent-secret>SECRET</span>`, ""], [`<span aria-hidden="true">SECRET</span>`, ""], [`<span style="opacity:0">SECRET</span>`, ""],
		[`<span id="held" contenteditable="true">SECRET</span>`, `agent.registerElement("key", document.getElementById("held"), {label: "Key", role: "textbox", ops: ["fill"]});`],
	] as const) {
		const shop = await open(`<main><h1>Keys</h1><ul><li><span>Row 5</span> ${cell} <button type="button" class="more">More</button></li></ul></main><div id="end"></div>`, "{}", `${setup} document.addEventListener("click", ({target}) => { if (target.matches(".more")) end.innerHTML = "<div role='menu'><button>Delete</button></div>"; })`);
		await shop.page.locator(".more").click();
		await shop.page.waitForTimeout(100);
		const snapshot = await shop.look();
		expect(whereIs(snapshot, "Delete")).toBe("Row 5");
		expect(JSON.stringify(snapshot)).not.toContain("SECRET");
	}
});

test("a viewer that a key turns to the next picture is not of the row it was opened from any more", async ({open}) => {
	const shop = await open(`<main><h1>Photos</h1><table>${["Ana", "Bia"].map((id) => `<tr><td>${id} Souza</td><td><button type="button" class="more">View</button></td></tr>`).join("")}</table></main><div id="end"></div>`, "{}", `
		const draw = (name) => { end.querySelector(".in").innerHTML = "<img alt='' width='50' height='50' src='/p/" + name + ".jpg'>"; };
		document.addEventListener("click", ({target}) => { if (target.matches(".more")) { end.innerHTML = "<div role='dialog' aria-label='Photo' tabindex='-1' style='position:fixed;inset:60px'><div class='in'></div><button>Delete</button></div>"; draw("ana"); end.firstChild.focus(); } });
		document.addEventListener("keydown", ({key}) => { if (key === "ArrowRight") draw("bia"); })`);
	await shop.page.locator(".more").first().click();
	await shop.page.waitForTimeout(1200);
	expect(whereIs(await shop.look(), "Delete")).toBe("Ana Souza | Photo");
	await shop.page.keyboard.press("ArrowRight");
	expect(whereIs(await shop.look(), "Delete")).toBe("Photo");
});

for (const [how, closed] of [["display", "display:none"], ["opacity", "opacity:0"], ["a move", "transform:translateX(2000px)"]] as const) {
	test(`opening the chat to answer, by ${how}, is no press on the page`, async ({open}) => {
		const shop = await open(`<main><h1>Settings</h1><button type="button">Publish</button></main><button type="button" id="launch" style="position:fixed;left:10px;bottom:10px">Chat</button>`, "{}", `const {style} = document.getElementById("chat"); const base = style.cssText; let isOpen = true; launch.onclick = () => { isOpen = !isOpen; style.cssText = base + (isOpen ? "" : ";${closed}"); }`);
		const first = idOf(await shop.look(), "Publish");
		await shop.page.locator("#launch").click();
		await shop.page.waitForTimeout(1200);
		expect(idOf(await shop.look(), "Publish")).toBe(first);
		await shop.page.locator("#launch").click();
		await shop.page.waitForTimeout(1200);
		expect(idOf(await shop.look(), "Publish")).toBe(first);
	});
}

test("a chat that comes by itself a moment after a press doesn't undo that", async ({open}) => {
	const shop = await open(`<main><h1>Settings</h1><button type="button" id="other">Bia</button><button type="button">Publish</button></main>`, "{}", `const {style} = document.getElementById("chat"); const base = style.cssText; style.cssText = base + ";display:none"; other.onclick = () => setTimeout(() => { style.cssText = base; }, 800)`);
	const first = idOf(await shop.look(), "Publish");
	await shop.page.locator("#other").click();
	await shop.page.waitForTimeout(1200);
	expect(idOf(await shop.look(), "Publish")).not.toBe(first);
});

const people = `<aside><ul>${["Ana", "Bia"].map((name) => `<li><button type="button">${name}</button></li>`).join("")}</ul></aside>`;
for (const type of ["pointerdown", "click"]) {
	test(`a press that chooses somebody and puts the chat aside too, by a ${type} outside it, still chooses`, async ({open}) => {
		const shop = await open(`${people}<main><h1>Customer</h1><p id="hint">Ready</p><button type="button">Refund last payment</button></main>`, "{}", `
			const {style} = document.getElementById("chat"); document.addEventListener("${type}", () => { style.display = "none"; });
			document.querySelector("aside").addEventListener("click", () => { document.getElementById("hint").textContent = "Ready "; })`);
		const first = idOf(await shop.look(), "Refund last payment");
		await shop.page.getByText("Bia").click();
		await shop.page.waitForTimeout(900);
		await shop.page.evaluate(() => { document.getElementById("chat")!.style.display = ""; });
		expect(idOf(await shop.look(), "Refund last payment")).not.toBe(first);
	});
}

test("the button that opens the chat may show another icon, and stand beside the panel that holds the chat: it still chooses nothing", async ({open}) => {
	const shop = await open(`<main><h1>Settings</h1><button type="button">Publish</button></main><div><button type="button" id="launch" aria-label="Open the chat"><i>+</i></button></div><div id="panel"></div>`, "{}", `
		const panel = document.getElementById("panel"), launch = document.getElementById("launch"); panel.append(document.getElementById("chat")); let isOpen = true;
		launch.onclick = () => { isOpen = !isOpen; panel.style.display = isOpen ? "" : "none"; document.body.classList.toggle("with-chat", isOpen); launch.setAttribute("aria-label", isOpen ? "Close the chat" : "Open the chat"); launch.innerHTML = isOpen ? "<i>x</i>" : "<i>+</i>"; }`);
	await shop.page.waitForTimeout(500);
	const first = idOf(await shop.look(), "Publish");
	for (let i = 0; i < 2; i += 1) {
		await shop.page.locator("#launch").click();
		await shop.page.waitForTimeout(1200);
	}
	expect(idOf(await shop.look(), "Publish")).toBe(first);
});
