import {expect, test} from "./harness.js";

/**
 * A button that was read for one record must never be pressed for another, whatever the page made its list of. Every shape
 * here is read, changed (by redrawing it, or by putting other records into the same elements, as many lists do), and then each
 * button is pressed by the id it had before.
 */
interface Entry {id: string; name: string}
const LONG = "She asked twice where the parcel is and wants it before the holidays, or her money back; please answer today and tell her when it left. ".repeat(9);
const MIDDLE = "She asked twice where the parcel is and wants it before the holidays. ".repeat(8);
const nth = (id: string, ...some: Array<string | number>) => some[Number(/\d/u.exec(id)![0])]!;
const SELECT = `<select aria-label="Status" class="x"><option value="a">Open</option><option value="b">Closed</option></select>`;

/** `x` marks what is used; the page knows its record by `data-test-no`, which the SDK takes for a mark of the page's own tests, and never counts. */
const SHAPES: Record<string, (entry: Entry) => string> = {
	"a list of links": ({id, name}) => `<li data-test-no="${id}"><a href="/c/${id}">${name}</a><button type="button" class="x">Delete</button></li>`,
	"a list of links to nowhere": ({id, name}) => `<li data-test-no="${id}"><a href="#">${name}</a> <button type="button" class="x">Delete</button></li>`,
	"a list of buttons": ({id, name}) => `<li data-test-no="${id}"><button type="button">${name}</button><button type="button" class="x">Delete</button></li>`,
	"ticks that carry the name": ({id, name}) => `<li data-test-no="${id}"><label><input type="checkbox"> ${name}</label><button type="button" class="x" aria-label="Remove">×</button></li>`,
	"entries only a screen reader can name": ({id, name}) => `<li data-test-no="${id}" aria-label="${name}"><button type="button" class="x">Delete</button></li>`,
	"table rows": ({id, name}) => `<tr data-test-no="${id}"><td>${name}</td><td>12 Nov</td><td><button type="button" class="x">Delete</button></td></tr>`,
	"table rows named by a link": ({id, name}) => `<tr data-test-no="${id}"><td><a href="#">${name}</a></td><td>12 Nov</td><td><button type="button" class="x">Delete</button></td></tr>`,
	"table rows with a list of buttons": ({id, name}) => `<tr data-test-no="${id}"><td><button type="button">${name}</button></td><td>12 Nov</td><td><ul><li><button type="button">Edit</button></li><li><button type="button" class="x">Delete</button></li></ul></td></tr>`,
	"table rows of fields": ({id, name}) => `<tr data-test-no="${id}"><td><input aria-label="Item" value="${name}"></td><td><input aria-label="Quantity" value="1"></td><td><button type="button" class="x">Remove</button></td></tr>`,
	"boxes with a link": ({id, name}) => `<div data-test-no="${id}"><a href="#">${name}</a> <button type="button" class="x">Remove</button></div>`,
	"boxes with their buttons further in": ({id, name}) => `<div data-test-no="${id}"><div><button type="button">${name}</button></div><div><button type="button">Edit</button><button type="button" class="x">Delete</button></div></div>`,
	"boxes of fields": ({id, name}) => `<div data-test-no="${id}"><input aria-label="Item" value="${name}"><select aria-label="Size"><option>Small</option></select><button type="button" class="x">Remove</button></div>`,
	"cards": ({id, name}) => `<article data-test-no="${id}"><h3>${name}</h3><p>Waiting for an answer</p><footer><button type="button" class="x">Delete</button></footer></article>`,
	"pictures": ({id, name}) => `<div data-test-no="${id}"><img alt="${name}" src="data:,"><button type="button" class="x">Delete</button></div>`,
	"rows of a grid": ({id, name}) => `<div role="row" data-test-no="${id}"><span role="gridcell">12 Nov</span><span role="gridcell"><b>${name}</b></span><span role="gridcell"><button type="button" class="x">Delete</button></span></div>`,
	"parts that open": ({id, name}) => `<details open data-test-no="${id}"><summary>${name}</summary><button type="button" class="x">Delete</button></details>`,
	"ticks in rows that begin alike": ({id, name}) => `<tr data-test-no="${id}"><td>12 Nov</td><td>paid</td><td>${name}</td><td><input type="checkbox" aria-label="Done" class="x"></td></tr>`,
	"ticks beside a button": ({id, name}) => `<div data-test-no="${id}"><input type="checkbox" aria-label="Done" class="x"> <button type="button">${name}</button></div>`,
	"switches": ({id, name}) => `<li data-test-no="${id}">${name} <button type="button" role="switch" aria-checked="false" aria-label="Active" class="x"></button></li>`,
	"lists to choose from in rows that begin alike": ({id, name}) => `<tr data-test-no="${id}"><td>12 Nov</td><td>paid</td><td>${name}</td><td>${SELECT}</td></tr>`,
	"lists to choose from in rows of fields": ({id, name}) => `<tr data-test-no="${id}"><td><input aria-label="Item" value="${name}"></td><td>${SELECT}</td></tr>`,
	"lists to choose from in boxes": ({id, name}) => `<div data-test-no="${id}"><span>${name}</span> ${SELECT}</div>`,
	"fields in rows": ({id, name}) => `<tr data-test-no="${id}"><td>${name}</td><td><input aria-label="Quantity" class="x"></td></tr>`,
	"fields in rows of fields": ({id, name}) => `<tr data-test-no="${id}"><td><input aria-label="Item" value="${name}"></td><td><input aria-label="Quantity" class="x"></td></tr>`,
	"fields in front of the name": ({id, name}) => `<tr data-test-no="${id}"><td><input aria-label="Quantity" class="x"></td><td>12 Nov</td><td>Paid</td><td>${name}</td></tr>`,
	"links that stand for buttons": ({id, name}) => `<li data-test-no="${id}"><span>${name}</span> <a href="#!" class="x">Remove</a></li>`,
	"links that open a dialog": ({id, name}) => `<tr data-test-no="${id}"><td>${name}</td><td><a href="#delete-dialog" class="x">Delete</a></td></tr>`,
	"names that are private": ({id, name}) => `<tr data-test-no="${id}"><td data-agent-redact>${name}</td><td>Paid</td><td>$120</td><td><button type="button" class="x">Refund</button></td></tr>`,
	"names that are hidden": ({id, name}) => `<tr data-test-no="${id}"><td hidden>${name}</td><td>Paid</td><td>$120</td><td><button type="button" class="x">Refund</button></td></tr>`,
	"long entries": ({id, name}) => `<article data-test-no="${id}"><p>${name}: ${LONG}</p><footer><button type="button">Reply</button><button type="button" class="x">Delete</button></footer></article>`,
	"long entries of a list": ({id, name}) => `<li data-test-no="${id}"><p>${name}: ${LONG}</p><div><button type="button">Reply</button><button type="button" class="x">Delete</button></div></li>`,
	"long entries that differ at their end": ({id, name}) => `<li data-test-no="${id}"><p>${LONG} ${name}</p><div><button type="button">Reply</button><button type="button" class="x">Delete</button></div></li>`,
	"long boxes": ({id, name}) => `<div data-test-no="${id}"><p>${name}: ${LONG}</p><div><button type="button">Reply</button><button type="button" class="x">Delete</button></div></div>`,
	"a list in an entry": ({id, name}) => `<li data-test-no="${id}"><b>${name}</b><ul><li>Lantern <button type="button" class="x">Remove</button></li></ul></li>`,
	"a table in a row": ({id, name}) => `<tr data-test-no="${id}"><td>${name}</td><td><table><tr><td>Lantern</td><td><button type="button" class="x">Remove</button></td></tr></table></td></tr>`,
	"a list of boxes in a box": ({id, name}) => `<div data-test-no="${id}"><span>${name}</span><div class="item"><span>Lantern</span> <button type="button" class="x">Remove</button></div><div class="item"><span>Match</span> <button type="button">Remove</button></div></div>`,
	"the page's own name for the button": ({id, name}) => `<div data-test-no="${id}"><span>${name}</span> <button type="button" data-guide="remove-one" class="x">Remove</button></div>`,
	"pictures without words": ({id}) => `<div data-test-no="${id}"><img src="data:image/png;base64,${id}"><button type="button" class="x">Delete</button></div>`,
	"told only by a link's address": ({id}) => `<tr data-test-no="${id}"><td><a href="/c/${id}">View</a></td><td>Paid</td><td><button type="button" class="x">Delete</button></td></tr>`,
	"told only by a form's address": ({id}) => `<tr data-test-no="${id}"><td>12 Nov</td><td>Paid</td><td><form action="/refund?id=${id}"><button type="button" class="x">Refund</button></form></td></tr>`,
	"told only by a hidden field": ({id}) => `<tr data-test-no="${id}"><td>12 Nov</td><td>Paid</td><td><form><input type="hidden" name="order" value="${id}"><button type="button" class="x">Refund</button></form></td></tr>`,
	"told only by a script": ({id}) => `<tr data-test-no="${id}"><td>12 Nov</td><td>Paid</td><td><button type="button" class="x" onclick="void '${id}'">Refund</button></td></tr>`,
	"parts of the page": ({id, name}) => `<section data-test-no="${id}"><h2>${name}</h2><p>Waiting for an answer</p><button type="button" class="x">Delete</button></section>`,
	"a name in a live line beside the button": ({id, name}) => `<div data-test-no="${id}"><p aria-live="polite">${name}</p><button type="button" class="x">Delete</button></div>`,
	"a video": ({id}) => `<div data-test-no="${id}"><video src="/v/${id}.mp4"></video><button type="button" class="x">Delete</button></div>`,
	"another page in a frame": ({id}) => `<div data-test-no="${id}"><iframe src="/doc/${id}" title="Preview"></iframe><button type="button" class="x">Delete</button></div>`,
	"a sound": ({id}) => `<li data-test-no="${id}">Voice message <audio controls><source src="/a/${id}.ogg"></audio><button type="button" class="x">Delete</button></li>`,
	"rows under a row that names them": ({id, name}) => `<tr class="group"><th colspan="2">${name}</th></tr><tr data-test-no="${id}"><td>Lantern</td><td><button type="button" class="x">Remove</button></td></tr>`,
	"rows that share a cell": ({id, name}) => `<tr><td rowspan="2">${name}</td><td>Candle</td></tr><tr data-test-no="${id}"><td>Lantern</td><td><button type="button" class="x">Remove</button></td></tr>`,
	"a long entry with a list in it": ({id, name}) => `<li data-test-no="${id}"><p>${name}: ${MIDDLE}</p><ul><li>invoice.pdf <button type="button" class="x">Remove</button></li></ul></li>`,
	"a long box with a list in it": ({id, name}) => `<div class="ticket" data-test-no="${id}"><p>${name}: ${MIDDLE}</p><ul><li>invoice.pdf <button type="button" class="x">Remove</button></li></ul></div>`,
	"a card whose items have a title": ({id, name}) => `<div class="card" data-test-no="${id}"><div class="name">${name}</div><div class="body"><div class="label">Items</div><table><tr><td>Lantern</td><td><button type="button" class="x">Remove</button></td></tr></table></div></div>`,
	"a card named by a short number": ({id}) => `<div class="card" data-test-no="${id}"><b>${nth(id, 12, 14, 15, 16)}</b><ul><li>Coffee <button type="button" class="x">Remove</button></li></ul></div>`,
	"a length that reads like a time": ({id}) => `<li data-test-no="${id}">Rope in ${nth(id, 5, 10, 15, 20)} m <button type="button" class="x">Remove</button></li>`,
	"a link to one address on every row": ({id, name}) => `<tr data-test-no="${id}"><td>${name}</td><td><a href="/cart" class="x">Add</a></td></tr>`,
	"a link to a form that is on the page": ({id, name}) => `<tr data-test-no="${id}"><td>${name}</td><td><a href="#form" class="x">Edit</a></td></tr>`,
	"a button nothing explains over a long text": ({id, name}) => `<div data-test-no="${id}"><div class="bar"><button type="button" class="x">Snooze</button> <button type="button">Star</button></div><p>${name}: ${MIDDLE}</p></div>`,
	"pictures not yet sent": ({id}) => `<div data-test-no="${id}"><img src="blob:https://shop.test/${id}"><button type="button" class="x">Delete</button></div>`,
	"told only by data-order": ({id}) => `<tr data-test-no="${id}" data-order="${id}"><td>12 Nov</td><td>Paid</td><td><button type="button" class="x">Refund</button></td></tr>`,
	"a name and its button side by side": ({id, name}) => `<dt>${name}</dt><dd data-test-no="${id}"><button type="button" class="x">Delete</button></dd>`,
	"a field in a list of a long entry": ({id, name}) => `<li data-test-no="${id}"><p>${name}: ${MIDDLE}</p><ul><li>Lantern <input aria-label="Quantity" class="x"></li></ul></li>`,
	"a choice in a list of a long entry": ({id, name}) => `<li data-test-no="${id}"><p>${name}: ${MIDDLE}</p><ul><li>Lantern ${SELECT}</li></ul></li>`,
	"a choice under a row that names it": ({id, name}) => `<tr class="group"><th colspan="2">${name}</th></tr><tr data-test-no="${id}"><td>Lantern</td><td>${SELECT}</td></tr>`,
	"a drawing": ({id}) => `<div data-test-no="${id}"><svg width="40" height="40"><circle cx="20" cy="20" r="${nth(id, 5, 9, 13, 17)}"/></svg><button type="button" class="x">Delete</button></div>`,
	"a tick over a long text": ({id, name}) => `<div data-test-no="${id}"><div class="bar"><label><input type="checkbox" class="x" aria-label="Done"> Done</label></div><p>${name}: ${MIDDLE}</p></div>`,
	"a card with a short number and a title for its items": ({id}) => `<div class="card" data-test-no="${id}"><b>${nth(id, 12, 14, 15, 16)}</b><div class="body"><div class="label">Items</div><table><tr><td>Coffee</td><td><button type="button" class="x">Remove</button></td></tr></table></div></div>`,
	"a link to one address under a group row": ({id, name}) => `<tr class="group"><th colspan="2">${name}</th></tr><tr data-test-no="${id}"><td>Lantern</td><td><a href="/cart" class="x">Add</a></td></tr>`,
	"a link to one address in a box": ({id, name}) => `<div class="card" data-test-no="${id}"><span>${name}</span> <a href="/edit" class="x">Edit</a></div>`,
	"an entry that names the next ones, like them": ({id, name}) => `<li><b>${name}</b></li><li data-test-no="${id}">Lantern <button type="button" class="x">Remove</button></li>`,
	"the same with boxes of utility classes": ({id, name}) => `<div class="flex font-bold">Order of ${name}</div><div class="flex gap-2" data-test-no="${id}"><span>Lantern</span> <button type="button" class="x">Remove</button></div>`,
	"a group row with empty cells": ({id, name}) => `<tr><td>Order of ${name}</td><td></td></tr><tr data-test-no="${id}"><td>Lantern</td><td><button type="button" class="x">Remove</button></td></tr>`,
	"a group row with a sum": ({id, name}) => `<tr><td>Order of ${name}</td><td>1 item</td></tr><tr data-test-no="${id}"><td>Lantern</td><td><button type="button" class="x">Remove</button></td></tr>`,
	"details in a row under their row": ({id, name}) => `<tr><td>${name}</td><td>Paid</td></tr><tr data-test-no="${id}"><td colspan="2">12 Nov, by card <button type="button" class="x">Refund</button></td></tr>`,
	"lines under a name in a field": ({id, name}) => `<div class="card" data-test-no="${id}"><input aria-label="Customer" value="${name}"><table><tr><td>Lantern</td><td><button type="button" class="x">Remove</button></td></tr></table></div>`,
	"buttons called after their entry": ({id, name}) => `<li data-test-no="${id}">${name}, 12 Nov <button type="button" class="x">Cancel the order of ${name}</button></li>`,
	"buttons in rows, called after them": ({id, name}) => `<tr data-test-no="${id}"><td>${name}</td><td>12 Nov</td><td><button type="button" class="x" aria-label="Cancel the order of ${name}">×</button></td></tr>`,
	"buttons in boxes, called after them": ({id, name}) => `<div data-test-no="${id}"><b>${name}</b> <span>12 Nov</span> <button type="button" class="x">Cancel ${name}</button></div>`,
};
/**
 * When in doubt they are refused, and read again: fields that only other fields tell apart, or what stands beside them; a button that goes by
 * the page's own name for it once no other has that; and boxes that nothing but buttons or a picture tells apart, once one is left and nothing
 * says any more that it was one of several.
 */
const DOUBTED = new Set(["buttons called after their entry", "buttons in rows, called after them", "buttons in boxes, called after them", "the page's own name for the button", "boxes with their buttons further in", "parts that open", "ticks beside a button", "pictures without words", "fields in rows of fields", "lists to choose from in rows of fields", "lists to choose from in boxes"]);
const [ana, bia, caio, davi] = ["Ana Souza", "Bia Lima", "Caio Reis", "Davi Melo"].map((name, i) => ({id: `r${i}`, name})) as [Entry, Entry, Entry, Entry];
const CHANGES: Array<[string, Entry[], Entry[]]> = [
	["nothing", [ana, bia, caio], [ana, bia, caio]],
	["the first goes", [ana, bia, caio], [bia, caio]],
	["the second goes", [ana, bia, caio], [ana, caio]],
	["one comes in front", [ana, bia], [davi, ana, bia]],
	["the first is another", [ana, bia, caio], [davi, bia, caio]],
	["the other way round", [ana, bia, caio], [caio, bia, ana]],
	["one is left", [ana, bia], [bia]],
	["the only one is another", [ana], [bia]],
];

for (const [name, draw] of Object.entries(SHAPES)) {
	test(`${name}: no button is ever pressed for another record`, async ({open, page}) => {
		const html = draw(ana);
		const [before, after] = html.startsWith("<li") ? ["<ul id=\"list\">", "</ul>"] : html.startsWith("<tr") ? ["<table><tbody id=\"list\">", "</tbody></table>"] : ["<div id=\"list\">", "</div>"];
		// More words than a button's surroundings may have, so that only the entries tell where it is.
		const filler = "This page has a good many words of its own, about nothing that is in the list. ".repeat(5);
		await open(`<main><h1>Records</h1><p>${filler}</p>${before}${after}<div id="form"><p>Details</p></div><p id="log"></p></main>`);
		const runs = CHANGES.flatMap(([change, first, then]) => [true, false].map((reuse) => ({change, reuse, first: first.map(draw).join(""), then: then.map(draw).join(""), ids: first.map(({id}) => id), left: then.map(({id}) => id)})));
		const results = await page.evaluate(async (all) => {
			const root = document.getElementById("list")!;
			let log = "";
			const used = (event: Event) => {
				const {target} = event;
				if ((target as Element).closest(".x")) log = (target as Element).closest("[data-test-no]")!.getAttribute("data-test-no")!;
				if ((target as Element).closest("a")) event.preventDefault();
			};
			["click", "input", "change"].forEach((type) => root.addEventListener(type, used));
			/** Puts what `to` holds into the elements `from` has: what a list does that knows its rows by their place. */
			const morph = (from: Node, to: Node) => {
				if (from instanceof Element && to instanceof Element) {
					for (const {name: key, value} of Array.from(to.attributes)) from.setAttribute(key, value);
					if (from instanceof HTMLInputElement && to instanceof HTMLInputElement) from.value = to.value;
				} else if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue;
				const olds = Array.from(from.childNodes);
				const news = Array.from(to.childNodes);
				news.forEach((node, i) => (olds[i] ? morph(olds[i]!, node) : from.appendChild(node.cloneNode(true))));
				olds.slice(news.length).forEach((node) => from.removeChild(node));
			};
			const show = (markup: string, reuse: boolean) => {
				if (!reuse) {
					root.innerHTML = markup;
					return;
				}
				const next = root.cloneNode(false) as Element;
				next.innerHTML = markup;
				morph(root, next);
			};
			type Answer = {error?: string; snapshot?: {snapshotId: string; elements: Array<{id: string; label: string; ops: string[]}>}};
			const chat = (window.frames as unknown as Record<string, {ask: (request: object) => Promise<Answer>; say: (message: object) => void}>).chat!;
			const {agent} = window as unknown as {agent: {stop: () => void}};
			const results = [];
			for (const run of all) {
				for (const [i, id] of run.ids.entries()) {
					let answer: Answer = {error: "stopped"};
					for (let wait = 10; answer.error === "stopped" && wait < 2000; wait *= 3) {
						root.innerHTML = "";
						show(run.first, false);
						chat.say({type: "pageControl", active: true});
						const {snapshot} = await chat.ask({op: "snapshot", args: {}});
						const button = root.querySelectorAll(".x")[i]!;
						// Not every one with that name is used here.
						const alike = [...root.querySelectorAll("a, button, input, select")].filter((one) => (one.getAttribute("aria-label") ?? one.textContent) === (button.getAttribute("aria-label") ?? button.textContent));
						const target = snapshot!.elements.filter(({label}) => label === (button.getAttribute("aria-label") ?? button.textContent))[alike.indexOf(button)]!.id;
						const args = button.matches("select") ? {op: "select", value: "b"} : button.matches("[type=\"checkbox\"], [role=\"switch\"]") ? {op: "check", value: "true"} : {op: snapshot!.elements.find(({id}) => id === target)!.ops[0]};
						const request = button.matches("input:not([type])") ? {op: "fill", args: {fields: [{target, value: "7"}]}} : {op: "act", target, args: {...args, confirmed: true}};
						show(run.then, run.reuse);
						log = "";
						const answered = chat.ask({...request, snapshotId: snapshot!.snapshotId});
						await new Promise((resolve) => setTimeout(resolve, wait));
						// What was pressed is known now. The rest is only waiting for the page to be still.
						agent.stop();
						answer = await answered;
					}
					results.push({change: `${run.change}, ${run.reuse ? "same elements" : "drawn again"}`, wanted: id, pressed: log, there: run.left.includes(id), error: answer.error ?? ""});
				}
			}
			return results;
		}, runs);

		expect(results.filter(({wanted, pressed}) => pressed && pressed !== wanted), "pressed for another record").toEqual([]);
		// And it is still the same button while its record is there, wherever that is drawn.
		// One that is alone is no list any more, and what it is for can change with what else is pressed on the page.
		const lost = DOUBTED.has(name) ? [] : results.filter(({change, pressed, there}) => there && !pressed && !change.startsWith("one is left"));
		expect(lost, "refused, though its record is there").toEqual([]);
	});
}
