/** What people choose without a word on ordinary pages, and what such pages do by themselves while a question waits. */
import {expect, idOf, test} from "./harness.js";

const customers = ["Ana Souza", "Bia Lima", "Caio Reis"];
const gridRows = customers.map((name, i) => `<div role="row" aria-selected="${i === 0}"><div role="gridcell">${name}</div></div>`).join("");
const tableRows = customers.map((name) => `<tr><td>${name}</td></tr>`).join("");
const folders = customers.map((name) => `<li role="treeitem" aria-expanded="false"><span>${name}</span></li>`).join("");
const letters = customers.map((name) => `<li>${name}</li>`).join("");

const CHOICES = [
	{how: "a click on a row of a grid", html: `<div role="grid" id="list">${gridRows}</div>`, setup: `list.addEventListener("click", ({target}) => { const row = target.closest("[role=row]"); for (const one of list.children) one.setAttribute("aria-selected", String(one === row)); })`},
	{how: "a click on a row that gets a class", html: `<table id="list">${tableRows}</table>`, setup: `list.addEventListener("click", ({target}) => { target.closest("tr").classList.add("selected"); })`},
	{how: "a click on a row that is drawn another way", html: `<table id="list">${tableRows}</table>`, setup: `list.addEventListener("click", ({target}) => { target.closest("tr").style.background = "#def"; })`},
	{how: "a click that only a field shows", html: `<input id="chosen" aria-label="Customer" value="Ana Souza"><div id="list">${customers.map((name) => `<div>${name}</div>`).join("")}</div>`, setup: `list.addEventListener("click", ({target}) => { document.getElementById("chosen").value = target.textContent; })`},
	{how: "a click on a row that ticks its box", html: `<table id="list">${customers.map((name) => `<tr><td><input type="checkbox" aria-label="${name}"></td><td>${name}</td></tr>`).join("")}</table>`, setup: `list.addEventListener("click", ({target}) => { const box = target.closest("tr").querySelector("input"); if (target !== box) box.checked = !box.checked; })`},
	{how: "a click on a folder of a tree", html: `<ul role="tree" id="list">${folders}</ul>`, setup: `list.addEventListener("click", ({target}) => { target.closest("li").setAttribute("aria-expanded", "true"); })`},
	{how: "a letter on the keyboard", html: `<ul id="list">${letters}</ul>`, setup: `document.addEventListener("keydown", ({key}) => { if (key === "j") list.children[1].className = "here"; })`, key: "j"},
];
for (const {how, html, setup, key} of CHOICES) {
	test(`what a button is for that stands in no record can be chosen without a word: ${how}`, async ({open}) => {
		const shop = await open(`<main><h1>Customers</h1><p><button type="button">Delete</button></p>${html}<p>Nothing here can be chosen.</p></main>`, "{}", setup);
		const first = idOf(await shop.look(), "Delete");
		await shop.page.getByText("Nothing here").click();
		await shop.page.waitForTimeout(500);
		expect(idOf(await shop.look(), "Delete")).toBe(first);
		if (key) await shop.page.keyboard.press(key);
		else await shop.page.getByText("Bia Lima").click();
		expect(idOf(await shop.look(), "Delete")).not.toBe(first);
	});
}

test("the lines of a table that say what one record is count for the button above it", async ({open}) => {
	const line = (key: string, value: string) => `<tr><th>${key}</th><td>${value}</td></tr>`;
	const about = (name: string) => line("Name", name) + line("Plan", "Pro, paid each month by card. ".repeat(9)) + line("Address", "Rua das Flores 100, beside the bakery. ".repeat(4));
	const shop = await open(`<main><h1>Customer</h1><p><button type="button">Refund last payment</button></p><table id="about">${about("Ana")}</table></main>`);
	const first = idOf(await shop.look(), "Refund last payment");
	await shop.page.evaluate((html) => { document.getElementById("about")!.innerHTML = html; }, about("Bia"));
	expect(idOf(await shop.look(), "Refund last payment")).not.toBe(first);
});

test("a page that goes on by itself: its clock, its carousel, its chat and its pictures signed anew change no id", async ({open}) => {
	const card = (i: number) => `<div class="card"><b>Lamp ${i}</b> <span>$${i}9.00</span></div>`;
	const shop = await open(`<main><h1>Paper lantern</h1><p>Kept for <b id="left">09:59</b></p><p>$25.00</p><button type="button">Buy now</button><h2>Others liked</h2><div id="ring">${card(1)}${card(2)}${card(3)}${card(4)}</div>
		<h2>Team</h2><table id="team"></table><h2>Help</h2><div id="talk"><div class="message">Hello</div><div class="message">How can I help?</div><div class="message">Anything at all.</div></div></main>`, "{}", `
		let seconds = 599, n = 0;
		const by = (id) => document.getElementById(id);
		const draw = () => { n += 1; by("team").innerHTML = "<tr><td><img alt='' src='https://files.shop.test/ana.png?X-Amz-Date=2026122" + n + "&X-Amz-Signature=9f" + n + "'></td><td>Ana</td><td><button type='button'>Take out</button></td></tr>"; };
		draw();
		setInterval(() => {
			seconds -= 1;
			by("left").textContent = "0" + Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
			by("ring").append(by("ring").firstElementChild);
			by("talk").insertAdjacentHTML("beforeend", "<div class='message'>Are you there? " + n + "</div>");
			draw();
		}, 1000)`);
	// Longer than a page takes to put its own cards there one after another.
	await shop.page.waitForTimeout(11_500);
	const told = async () => (await shop.look()).elements.filter(({label}) => label === "Buy now" || label === "Take out").map(({id, same}) => `${id} ${same}`);
	const first = await told();
	expect(first).toHaveLength(2);
	await shop.page.waitForTimeout(2200);
	expect(await told()).toEqual(first);
});

test("a tick in a form keeps its id while the form says what was filled in", async ({open}) => {
	const shop = await open(`<main><h1>New discount</h1><form><label>Code <input id="c"></label><label><input type="checkbox"> First order only</label><p id="sum"></p><button type="button">Save</button></form></main>`, "{}", `document.querySelector("form").oninput = () => { sum.textContent = c.value + " it is"; }`);
	const first = await shop.look();
	const typed = await shop.ask({op: "fill", snapshotId: first.snapshotId, args: {fields: [{target: idOf(first, "Code"), value: "SUMMER"}]}});
	expect(await shop.ask({op: "act", target: idOf(first, "First order only"), snapshotId: typed.snapshot!.snapshotId, args: {op: "check", value: "true", confirmed: true}})).toMatchObject({ok: true});
});

test("a page that draws its content after \"Loading\" teaches nothing: a sum or a name that is another by then is told", async ({open}) => {
	const total = `<section><p id="t">Total $10</p><button type="button">Confirm order</button></section>`;
	const pages = [
		{first: `<h1>Order</h1><section>Loading</section>`, then: `<h1>Order</h1>${total}`},
		{first: `<h1>Order</h1><div>Loading</div>`, then: `<h1>Order</h1><div><p id="t">Total $10</p></div><button type="button">Confirm order</button>`},
		{first: `<h1>Order</h1><div class="card">Loading</div>`, then: `<h1>Order</h1><div class="card" id="t">Total $10</div><div class="card">A message</div><button type="button">Confirm order</button>`},
	];
	for (const {first, then} of pages) {
		const shop = await open(`<main id="page">${first}</main>`);
		await shop.page.waitForTimeout(400);
		// As a framework does it: what stays the same is left, the rest is put in its place.
		await shop.page.evaluate((html) => {
			const page = document.getElementById("page")!;
			const next = document.createElement("main");
			next.innerHTML = html;
			page.lastElementChild!.remove();
			while (next.children.length > 1) page.append(next.children[1]!);
		}, then);
		await shop.page.waitForTimeout(300);
		const told = async () => (await shop.look()).elements.map(({id, same}) => `${id} ${same}`).join();
		const before = await told();
		await shop.page.evaluate(() => { document.getElementById("t")!.innerHTML = "Total $90,000"; });
		expect(await told(), then).not.toBe(before);
	}
});

test("a total that is counted up is no clock, and the time in a link's address says which it is", async ({open}) => {
	const shop = await open(`<main><h1>Ride</h1><p id="t">Total $6</p><button type="button">Confirm</button><p>Trip <a id="link" href="/cancel?ts=1766500000">Cancel</a></p></main>`, "{}", `let sum = 6; window.run = setInterval(() => { sum += 1; document.getElementById("t").textContent = "Total $" + sum; }, 1000)`);
	await shop.page.waitForTimeout(3300);
	const told = async () => (await shop.look()).elements.map(({id, same}) => `${id} ${same}`);
	const [confirm, cancel] = await told();
	await shop.page.waitForTimeout(1100);
	expect((await told())[0]).not.toBe(confirm);
	await shop.page.evaluate(() => { document.getElementById("link")!.setAttribute("href", "/cancel?ts=1766500999"); });
	expect((await told())[1]).not.toBe(cancel);
});

test("cards that come one after another as a page loads are no feed: the sum in one of them counts", async ({open}) => {
	const shop = await open(`<main><h1>Paper lantern</h1><div id="cards"><div class="card">Seller Ana Souza</div></div><button type="button">Confirm order</button></main>`, "{}", `
		const add = (words) => document.getElementById("cards").insertAdjacentHTML("beforeend", "<div class='card'>" + words + "</div>");
		["Rated 5 of 5", "Similar things", "<b id='t'>$100</b>", "Delivery", "Questions", "Reviews"].forEach((words, i) => setTimeout(() => add(words), 400 * (i + 1)))`);
	await shop.page.waitForTimeout(3000);
	const told = async () => (await shop.look()).elements.map(({id, same}) => `${id} ${same}`).join();
	const before = await told();
	await shop.page.evaluate(() => { document.getElementById("t")!.textContent = "$900"; });
	expect(await told()).not.toBe(before);
});

test("a clock on the wall changes nothing, another time does", async ({open}) => {
	const shop = await open(`<main><h1>Till 3</h1><p id="now"></p><button type="button">Close till</button></main>`, "{}", `
		window.show = (minutes) => { const at = new Date(Date.now() + minutes * 60000); document.getElementById("now").textContent = String(at.getHours()).padStart(2, "0") + ":" + String(at.getMinutes()).padStart(2, "0"); }; show(0)`);
	const show = (minutes: number) => shop.page.evaluate((by) => (window as unknown as {show: (minutes: number) => void}).show(by), minutes);
	const told = async () => (await shop.look()).elements.map(({id, same}) => `${id} ${same}`).join();
	const before = await told();
	await show(1);
	expect(await told()).toBe(before);
	await show(90);
	expect(await told()).not.toBe(before);
});

test("an appointment at this very minute, or one that is counted down to, is still somebody's", async ({open}) => {
	const shop = await open(`<main><h1>Today</h1><p id="who"></p><button type="button">Cancel appointment</button></main>`, "{}", `
		const at = new Date(); window.show = (name) => { document.getElementById("who").textContent = String(at.getHours()).padStart(2, "0") + ":" + String(at.getMinutes()).padStart(2, "0") + " " + name; }; show("Ana Souza")`);
	const show = (name: string) => shop.page.evaluate((who) => (window as unknown as {show: (name: string) => void}).show(who), name);
	const told = async () => (await shop.look()).elements.map(({id, same}) => `${id} ${same}`).join();
	const before = await told();
	await show("Bia Lima");
	expect(await told()).not.toBe(before);
});

test("a press costs next to nothing, however large the page is", async ({open}) => {
	const lines = Array.from({length: 6000}, (_, i) => `<p>Line ${i} <b>of a long text</b></p>`).join("");
	const shop = await open(`<main><h1>Orders</h1><button type="button" id="one">Open</button><article>${lines}</article></main>`, "{}", `
		window.took = []; let from = 0;
		window.addEventListener("pointerdown", () => { from = performance.now(); }, true);
		document.getElementById("one").addEventListener("pointerdown", () => { window.took.push(performance.now() - from); })`);
	for (let i = 0; i < 5; i += 1) await shop.page.locator("#one").click();
	const took = await shop.page.evaluate(() => (window as unknown as {took: number[]}).took);
	expect(took).toHaveLength(5);
	expect(Math.min(...took)).toBeLessThan(30);
});

test("a click on nothing, the Tab key, Escape and scrolling choose nothing, whatever moves on the page meanwhile", async ({open}) => {
	const shop = await open(`<header id="top"><button type="button">One</button><button type="button">Two</button></header><main><h1>Settings</h1><p>Store hours</p><button type="button">Publish</button></main><div style="height:3000px"></div><footer><span id="clock">10:00:00</span></footer>`, "{}", `
		let s = 0; setInterval(() => { s += 1; document.getElementById("clock").textContent = "10:00:" + String(s % 60).padStart(2, "0"); }, 1000);
		document.addEventListener("focusin", ({target}) => { document.querySelector(".seen")?.classList.remove("seen"); target.classList.add("seen"); });
		addEventListener("scroll", () => document.getElementById("top").classList.toggle("small", scrollY > 50));`);
	await shop.page.waitForTimeout(2300);
	const first = idOf(await shop.look(), "Publish");
	const ways: Array<() => Promise<unknown>> = [
		() => shop.page.mouse.click(700, 500), () => shop.page.keyboard.press("Tab"), () => shop.page.keyboard.press("Escape"), () => shop.page.getByText("Store hours").dblclick(),
		async () => { await shop.page.mouse.move(600, 500); await shop.page.mouse.down(); await shop.page.mouse.wheel(0, 300); await shop.page.waitForTimeout(100); await shop.page.mouse.up(); },
	];
	for (const [i, act] of ways.entries()) {
		await act();
		await shop.page.waitForTimeout(500);
		expect(idOf(await shop.look(), "Publish"), `way ${i}`).toBe(first);
	}
});

test("what the page changes is followed at next to no cost, however much it is", async ({open}) => {
	const shop = await open(`<main><h1>Prices</h1><div id="box">${Array.from({length: 1000}, (_, i) => `<div class="c">Price ${i}</div>`).join("")}</div><div id="far">${Array.from({length: 1000}, (_, i) => `<span>x${i}</span>`).join("")}</div></main>`);
	await shop.page.waitForTimeout(1600);
	const took = await shop.page.evaluate(async () => {
		const box = document.getElementById("box")!;
		const other = [...document.getElementById("far")!.children];
		const all: number[] = [];
		for (let n = 0; n < 8; n += 1) {
			box.prepend(box.lastElementChild!);
			for (const one of other) one.firstChild!.nodeValue = `x${n}`;
			const from = performance.now();
			// What observers do comes before this goes on.
			await new Promise<void>((resolve) => { queueMicrotask(() => queueMicrotask(resolve)); });
			all.push(performance.now() - from);
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
		return all;
	});
	expect(Math.min(...took)).toBeLessThan(25);
});

test("an agent can work on a page that never stands still", async ({open}) => {
	const shop = await open(`<main><h1>Orders</h1><p>Kept for <b id="left">09:59</b></p><p><button type="button">Refresh</button> <button type="button">Export</button></p><table>${customers.map((name) => `<tr><td>${name}</td><td><button type="button">Details</button></td></tr>`).join("")}</table>
		<div id="feed"><div class="item">One</div><div class="item">Two</div><div class="item">Three</div></div><p id="log"></p></main>`, "{}", `
		let seconds = 599, n = 0; document.addEventListener("click", ({target}) => { document.getElementById("log").textContent = target.textContent; });
		setInterval(() => { seconds -= 1; document.getElementById("left").textContent = "0" + Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0"); }, 1000);
		setInterval(() => { n += 1; document.getElementById("feed").insertAdjacentHTML("afterbegin", "<div class='item'>New " + n + "</div>"); }, 1700);`);
	await shop.page.waitForTimeout(11_000);
	let snapshot = await shop.look();
	const refused: string[] = [];
	for (const [label, on] of [["Details", "Ana"], ["Export", ""], ["Details", "Bia"], ["Refresh", ""], ["Details", "Caio"], ["Export", ""]] as const) {
		// As long as a model thinks.
		await shop.page.waitForTimeout(1500);
		const answer = await shop.ask({op: "act", target: idOf(snapshot, label, on), snapshotId: snapshot.snapshotId, args: {op: "click", confirmed: true}});
		if (!answer.ok) refused.push(`${label} ${on}: ${answer.error}`);
		snapshot = answer.snapshot ?? await shop.look();
	}
	expect(refused).toEqual([]);
});

test("a page that is read from the right goes on to the left", async ({open}) => {
	const shop = await open(`<main style="position:relative;height:300px"><h1>Orders</h1><div style="position:absolute;top:80px;left:-600px;width:300px">Further on <button type="button">Next</button></div></main><div style="position:absolute;top:0;left:3000px">Drawer</div>`, "{}", `document.documentElement.dir = "rtl"`);
	const said = JSON.stringify(await shop.look());
	expect(said).toContain("Further on");
	expect(said).not.toContain("Drawer");
});
