import {utf8Bytes, type PageSnapshot} from "../src/protocol.js";
import {expect, idOf, test, written} from "./harness.js";

const names = ["Ana Souza", "Bruno Lima", "Carla Dias", "Davi Rocha"];
const row = (i: number) => `<tr><td>#${1000 + i}</td><td>${names[i % 4]}</td><td>$${i}</td><td><button type="button">Delete</button></td></tr>`;
const table = (from: number, count: number) => `<table><thead><tr><th>Order</th><th>Customer</th><th>Total</th><th></th></tr></thead><tbody>${Array.from({length: count}, (_, i) => row(from + i)).join("")}</tbody></table>`;
const menu = `<nav><a href="/orders">Orders</a><a href="/rules">Rules</a></nav>`;
const notes = Array.from({length: 60}, (_, i) => `<p>Note ${i}: ${"the parcel left on time and came whole ".repeat(4)}</p>`).join("");
const page = `${menu}<main><h1>Orders</h1>${table(0, 150)}<h2>Payments</h2>${table(500, 60)}<h2>Notes</h2>${notes}</main>`;

test("a long page comes in parts that hold all of it, once", async ({open}) => {
	const shop = await open(page);
	const first = await shop.look({region: "page-1"});
	const {parts, more} = first.page!;
	expect(more).toBe(false);
	expect(parts.length).toBeGreaterThan(3);
	const all: PageSnapshot[] = [];
	for (let part = 1; part <= parts.length; part += 1) all.push(await shop.look({region: `page-${part}`}));
	for (const [i, snapshot] of all.entries()) {
		expect(snapshot.page).toMatchObject({part: i + 1, parts});
		expect(snapshot.truncated).toBe(false);
		expect(utf8Bytes(snapshot)).toBeLessThan(14 * 1024);
		expect(written(snapshot, snapshot.page!.menu)).toEqual(["[Orders] [Rules]"]);
	}
	const lines = all.flatMap((snapshot) => written(snapshot));
	for (let i = 0; i < 150; i += 1) expect(lines.filter((line) => line.startsWith(`#${1000 + i} |`)), `order ${i}`).toHaveLength(1);
	for (let i = 0; i < 60; i += 1) expect(lines.filter((line) => line.startsWith(`Note ${i}:`))).toHaveLength(1);
	// A table that goes on in the next part says its columns again.
	expect(written(all[1]!)[0]).toBe("Order | Customer | Total");
	expect(parts[0]).toBe("Orders");
	expect(parts).toContain("Orders (continued)");
	expect(parts.some((name) => name.startsWith("Payments"))).toBe(true);
	expect((await shop.ask({op: "snapshot", args: {region: `page-${parts.length + 1}`}})).error).toBe("unknown_target");
});

test("without a part it is the one on screen", async ({open}) => {
	const shop = await open(page);
	expect((await shop.look()).page!.part).toBe(1);
	await shop.page.evaluate(() => [...document.querySelectorAll("p")].at(-1)!.scrollIntoView());
	const onScreen = await shop.page.evaluate(() => [...document.querySelectorAll("p")].filter((note) => note.getBoundingClientRect().top >= 0 && note.getBoundingClientRect().bottom <= innerHeight).map((note) => /^Note \d+:/u.exec(note.textContent!)![0]));
	expect(onScreen.length).toBeGreaterThan(5);
	const read = written(await shop.look()).join("\n");
	// All of it, unless a part ends in the middle of the screen: then the one that has most of it.
	expect(onScreen.filter((note) => read.includes(note)).length).toBeGreaterThanOrEqual(onScreen.length / 2);
	expect(read).not.toContain("#1000 |");
});

test("what the chat needs to see again is there whatever the part", async ({open}) => {
	const shop = await open(page);
	const first = await shop.look({region: "page-1"});
	const id = idOf(first, "Delete", "#1003");
	expect((await shop.look({include: [id]})).page!.part).toBe(1);
	const both = await shop.look({region: `page-${first.page!.parts.length}`, include: [id, "not-there"]});
	const element = both.elements.find((entry) => entry.id === id)!;
	expect(element).toMatchObject({label: "Delete"});
	expect(both.page!.places[element.at!]).toBe("#1003 | Davi Rocha | $3");
	expect(written(both).some((line) => line.includes("Delete"))).toBe(false);
});

test("something read with another part of the same screen can still be used", async ({open}) => {
	const shop = await open(`<main><h1>Orders</h1><p><a href="#top">Go up</a></p>${table(0, 200)}</main>`);
	const link = idOf(await shop.look({region: "page-1"}), "Go up");
	const second = await shop.look({region: "page-2"});
	expect(second.elements.some((element) => element.id === link)).toBe(false);
	expect(await shop.ask({op: "act", target: link, snapshotId: second.snapshotId, args: {op: "open"}})).toMatchObject({ok: true});
});

test("a list of ten thousand rows is read around the screen, in time", async ({open}) => {
	const shop = await open(`${menu}<main><h1>Orders</h1>${table(0, 10_000)}</main>`);
	const top = await shop.look();
	expect(written(top).slice(0, 3)).toEqual(["# Orders", "Order | Customer | Total", "#1000 | Ana Souza | $0 | [Delete]"]);
	const end = await shop.look({region: `page-${top.page!.parts.length}`});
	expect(written(end).at(-1)).toBe("(… 9600 more below)");

	await shop.page.evaluate(() => document.querySelectorAll("tbody tr")[5000]!.scrollIntoView());
	const middle = await shop.look();
	expect(written(middle).some((line) => line.startsWith("#6000 |"))).toBe(true);
	const start = await shop.look({region: "page-1"});
	expect(written(start).slice(0, 3)).toEqual(["# Orders", "Order | Customer | Total", "(… 4900 more above)"]);

	const took = await shop.page.evaluate(() => {
		const times = Array.from({length: 9}, () => {
			const from = performance.now();
			window.agent.snapshot();
			return performance.now() - from;
		}).sort((a, b) => a - b);
		return times[4]!;
	});
	console.log(`      a reading of 10,000 rows: ${took.toFixed(0)} ms`);
	expect(took).toBeLessThan(400);
});

test("a page with too much of everything still answers in time, and says that it goes on", async ({open}) => {
	const shop = await open(`<main><h1>All</h1><div id="all"></div></main>`);
	const took = await shop.page.evaluate(() => {
		// 60,000 paragraphs in boxes of 300: no single list is long.
		const box = (i: number) => `<section>${Array.from({length: 300}, (_, j) => `<p>Entry ${i}.${j} of the archive</p>`).join("")}</section>`;
		document.getElementById("all")!.innerHTML = Array.from({length: 200}, (_, i) => box(i)).join("");
		document.body.getBoundingClientRect();
		const from = performance.now();
		window.agent.snapshot();
		return performance.now() - from;
	});
	console.log(`      a reading of 60,000 paragraphs: ${took.toFixed(0)} ms`);
	expect(took).toBeLessThan(2500);
	const snapshot = await shop.look();
	expect(snapshot.page!.more).toBe(true);
	expect(written(snapshot)[0]).toBe("# All");
});

test("a long form comes in parts too, named by what it is about", async ({open}) => {
	const field = (i: number) => `<div><label for="f${i}">Field ${i}</label><input id="f${i}" value="value ${i} ${"x".repeat(60)}"></div>`;
	const shop = await open(`<main><h1>Long form</h1><form>${Array.from({length: 200}, (_, i) => field(i)).join("")}</form></main>`);
	const first = await shop.look({region: "page-1"});
	const last = await shop.look({region: `page-${first.page!.parts.length}`});
	expect(first.elements.length).toBeLessThanOrEqual(80);
	expect(idOf(last, "Field 199")).toBeTruthy();
	expect(first.page!.parts.slice(1).every((name) => name === "Long form (continued)")).toBe(true);
});

test("long lists to choose from weigh what is sent of them, and the one that is chosen is", async ({open}) => {
	const select = `<select aria-label="Product">${Array.from({length: 300}, (_, i) => `<option value="p${i}"${i === 250 ? " selected" : ""}>Product number ${i} of the catalogue</option>`).join("")}</select>`;
	const shop = await open(`<main><h1>Order</h1><table>${Array.from({length: 30}, (_, i) => `<tr><td>Line ${i}</td><td>${select}</td></tr>`).join("")}</table></main>`);
	const snapshot = await shop.look();
	expect(snapshot.page!.parts.length).toBeLessThan(15);
	const product = snapshot.elements.find(({label}) => label === "Product")!;
	expect(product.options).toHaveLength(50);
	expect(product.options!.at(-1)).toEqual({value: "p250", label: "Product number 250 of the catalogue"});
	// One that was not listed can still be chosen.
	expect(await shop.ask({op: "act", target: product.id, snapshotId: snapshot.snapshotId, args: {op: "select", value: "p200", confirmed: true}})).toMatchObject({ok: true});
});
