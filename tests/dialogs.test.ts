import {describe, expect, it, vi} from "vitest";
import {openPage} from "./harness.js";

/**
 * What Radix's modals do to the page (`hideOthers` of the `aria-hidden` package): everything beside the dialog, at every
 * level down to it, gets aria-hidden, except live regions and scripts. The dialog itself says no `aria-modal`.
 */
function hideOthers(dialog: Element): () => void {
	const targets = [dialog, ...document.body.querySelectorAll("[aria-live], script")];
	const marked: Element[] = [];
	const deep = (parent: Element) => {
		if (targets.includes(parent)) return;
		for (const node of Array.from(parent.children)) {
			if (targets.some((target) => node.contains(target))) deep(node);
			else if (!node.hasAttribute("aria-hidden")) {
				node.setAttribute("aria-hidden", "true");
				node.setAttribute("data-aria-hidden", "true");
				marked.push(node);
			}
		}
	};
	deep(document.body);
	return () => marked.forEach((node) => {
		node.removeAttribute("aria-hidden");
		node.removeAttribute("data-aria-hidden");
	});
}
/** `Dialog.Portal`: focus guards at the body's edges, the overlay and the content at its end. */
function openRadix(content: string, {modal = true, role = "dialog"} = {}) {
	const guard = () => Object.assign(document.createElement("span"), {tabIndex: 0});
	const overlay = document.createElement("div");
	const dialog = document.createElement("div");
	dialog.setAttribute("role", role);
	dialog.setAttribute("data-state", "open");
	dialog.innerHTML = content;
	const guards = [guard(), guard()] as const;
	document.body.prepend(guards[0]);
	document.body.append(...(modal ? [overlay] : []), dialog, guards[1]);
	const undo = modal ? hideOthers(dialog) : () => {};
	return {dialog, close: () => {
		undo();
		[...guards, overlay, dialog].forEach((el) => el.remove());
	}};
}

const shop = (html = `<div id="root"><header>Shop <svg aria-hidden="true"></svg></header><main><button id="b" type="button">Delete account</button></main></div>`, options = {}) => {
	const page = openPage(html, options);
	const clicked = vi.fn();
	page.$("#b").addEventListener("click", clicked);
	const add = (id: string) => page.agent.registerElement(id, () => document.getElementById(id), {label: id, ops: ["click"], risk: "none"});
	add("b");
	return {page, clicked, add, ids: async () => (await page.look()).elements.map((element) => element.id)};
};

describe("a dialog that hides the page around it", () => {
	it.each(["dialog", "alertdialog"])("is a modal: role %s", async (role) => {
		const {page, clicked, add, ids} = shop();
		add("in");
		const {snapshotId, dialog} = await page.look();
		expect(dialog).toBeNull();
		const {close} = openRadix(`<button id="in">Save</button>`, {role});
		expect(await page.look()).toMatchObject({dialog: "open", elements: [{id: "in"}]});
		expect(await page.ask({op: "act", target: "b", snapshotId, args: {op: "click"}})).toMatchObject({ok: false, error: "stale_snapshot"});
		expect(await page.act("b", {op: "click"})).toMatchObject({ok: false, error: "element_hidden"});
		expect(await page.act("in", {op: "click"})).toMatchObject({ok: true});
		expect(clicked).not.toHaveBeenCalled();
		close();
		expect(await page.look()).toMatchObject({dialog: null});
		expect(await ids()).toEqual(["b"]);
	});

	it("with inert instead of aria-hidden, or as an open <dialog>", async () => {
		for (const html of [`<div role="dialog" id="m"><i id="in">x</i></div>`, `<dialog open id="m"><i id="in">x</i></dialog>`]) {
			const {page, add, ids} = shop(`<main inert><button id="b">b</button></main>${html}`);
			add("in");
			expect((await page.look()).dialog).toBe("open");
			expect(await ids()).toEqual(["in"]);
			page.agent.destroy();
		}
	});

	it("keeps out what the page left unhidden for announcements only", async () => {
		const {page, add, ids} = shop(`<div id="root"><main><button id="b" type="button">b</button></main><div aria-live="polite">Saved <button id="undo">Undo</button></div></div>`);
		add("undo");
		add("in");
		openRadix(`<button id="in">x</button>`);
		expect(await ids()).toEqual(["in"]);
		expect((await page.look()).dialog).toBe("open");
	});

	it("drawn inside the page, not at its end", async () => {
		const {page, add, ids} = shop(`<div id="root"><button id="b" type="button">b</button><section>Text <div><div role="dialog" id="m"><i id="in">x</i></div></div></section></div>`);
		add("in");
		expect((await page.look()).dialog).toBeNull();
		// The words beside it are bare text, which no attribute can hide: then the page is not hidden.
		hideOthers(page.$("#m"));
		expect((await page.look()).dialog).toBeNull();
		page.$("section").firstChild!.remove();
		expect((await page.look()).dialog).toBe("open");
		expect(await ids()).toEqual(["in"]);
	});

	it("nested: only the top one is there, and the first one again after it", async () => {
		const {page, add, ids} = shop();
		add("one");
		add("two");
		openRadix(`<button id="one">1</button>`);
		const {snapshotId} = await page.look();
		const second = openRadix(`<button id="two">2</button>`);
		expect(await ids()).toEqual(["two"]);
		expect(await page.ask({op: "act", target: "one", snapshotId, args: {op: "click"}})).toMatchObject({error: "stale_snapshot"});
		second.close();
		expect(await ids()).toEqual(["one"]);
	});

	it("lets a list or a small dialog opened from it be used, wherever it is drawn", async () => {
		const {page, add, ids} = shop();
		add("one");
		add("day");
		add("option");
		openRadix(`<button id="one">1</button>`);
		openRadix(`<button id="day">1</button>`, {modal: false});
		document.body.insertAdjacentHTML("beforeend", `<div data-radix-popper-content-wrapper><div role="listbox"><div role="option" id="option">x</div></div></div>`);
		expect(await ids()).toEqual(["one", "day", "option"]);
		expect((await page.look()).dialog).toBe("open");
	});
});

describe("a dialog beside a page that stays usable", () => {
	it("is no modal, whatever decoration or closed drawer is hidden there", async () => {
		const {page, add, ids} = shop(`<div id="root"><span aria-hidden="true">★</span><nav aria-hidden="true"><a href="/x">Closed drawer</a></nav><main><button id="b" type="button">b</button></main></div>`);
		add("in");
		openRadix(`<button id="in">x</button>`, {modal: false});
		expect((await page.look()).dialog).toBeNull();
		expect(await ids()).toEqual(["b", "in"]);
	});
});

describe("the chat and the control bar", () => {
	it("say nothing about the page, hidden or shown", async () => {
		const {page, add, ids} = shop(`<div id="root"><button id="b" type="button">b</button></div><aside id="panel">Assistant <button>Close</button><iframe id="chat"></iframe></aside>`, {ownUi: [() => document.getElementById("panel")]});
		add("in");
		page.say({type: "pageControl", v: 1, active: true});
		const {close} = openRadix(`<button id="in">x</button>`);
		// A library that leaves live regions alone leaves Stop within reach.
		expect(page.$("[data-agent-control-bar]").hasAttribute("aria-hidden")).toBe(false);
		// The host shows its chat again, so the person can answer it.
		page.$("#panel").removeAttribute("aria-hidden");
		expect((await page.look()).dialog).toBe("open");
		expect(await ids()).toEqual(["in"]);
		close();
		page.$("#panel").setAttribute("aria-hidden", "true");
		page.$("#root").innerHTML = "";
		openRadix(`<button id="in">x</button>`, {modal: false});
		expect((await page.look()).dialog).toBeNull();
	});
	it("a chat that is itself the dialog is not a modal of the page", async () => {
		const {page, ids} = shop(`<main id="root"><button id="b" type="button">b</button></main><div role="dialog" id="panel"><iframe id="chat"></iframe></div>`);
		expect(await ids()).toEqual(["b"]);
		// The page it hides can't be read either: that is what hidden means.
		page.$("#root").setAttribute("aria-hidden", "true");
		expect(await page.look()).toMatchObject({dialog: null, elements: []});
	});
});

describe("a hidden part of the page", () => {
	it.each([`aria-hidden="true"`, "inert"])("%s: its elements, regions, text and messages are not there", async (attribute) => {
		const page = openPage(`<main id="m">Shown <div ${attribute}>hush <button id="b">b</button><p id="p" role="alert">hush</p><div id="r">hush</div><input id="i"></div></main>`, {messages: "page", onPoint: () => true});
		page.agent.registerElement("b", page.$("#b"), {label: "B", ops: ["click"]});
		page.agent.registerElement("i", page.$("#i"), {label: "I", ops: ["fill"]});
		page.agent.registerRegion("r", {label: "R", rows: () => [{key: "k", cells: ["hush"]}], rowActions: {open: () => {}}}, page.$("#r"));
		page.agent.registerRegion("m", {label: "M", outline: true}, page.$("#m"));
		page.agent.registerMessage(page.$("#p"));
		const snapshot = await page.look();
		expect(snapshot).toMatchObject({elements: [], messages: [], regions: [{id: "m", text: "Shown"}]});
		expect(snapshot.regions).toHaveLength(1);
		expect(await page.act("b", {op: "click"})).toMatchObject({error: "element_hidden"});
		expect(await page.fill({i: "x"})).toMatchObject({error: "element_hidden"});
		expect(await page.act({region: "r", rowKey: "k"}, {op: "open"})).toMatchObject({error: "element_hidden"});
		expect(await page.ask({op: "point", target: "b", args: {text: "x"}})).toMatchObject({error: "element_hidden"});
	});
	it("also around a web component", async () => {
		const {page, ids} = shop(`<div aria-hidden="true"><div id="host"></div></div><button id="b">b</button>`);
		page.$("#host").attachShadow({mode: "open"}).innerHTML = `<button>x</button>`;
		page.agent.registerElement("deep", page.$("#host").shadowRoot!.querySelector("button")!, {label: "Deep", ops: ["click"]});
		expect(await ids()).toEqual(["b"]);
	});
	it("a decorative icon leaves its button usable", async () => {
		const {page, clicked} = shop(`<button id="b" type="button"><svg aria-hidden="true"></svg><span aria-hidden="true">×</span></button>`);
		expect(await page.act("b", {op: "click"})).toMatchObject({ok: true});
		expect(clicked).toHaveBeenCalledOnce();
	});
	it(`aria-hidden="false" hides nothing`, async () => {
		const {ids} = shop(`<div aria-hidden="false"><button id="b">b</button></div>`);
		expect(await ids()).toEqual(["b"]);
	});
});
