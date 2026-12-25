import {describe, expect, it, vi} from "vitest";
import {flush, openPage} from "./harness.js";

const LISTED = {attributeIds: ["listed", "discount-save"]};
const ids = (snapshot: {elements: Array<{id: string}>}) => snapshot.elements.map((element) => element.id);

describe("registry only", () => {
	it("shows nothing that was not declared", async () => {
		const page = openPage(`<h1>Secret plan</h1><input id="x" value="private"><button>Delete all</button><div role="alert">Undeclared</div>`);
		expect(await page.look()).toMatchObject({elements: [], regions: [], messages: []});
		expect(await page.act("x", {op: "click"})).toMatchObject({ok: false, error: "unknown_target"});
	});

	it("takes an attribute only for a listed id", async () => {
		const page = openPage(`
			<button data-guide="listed" data-guide-label="Listed" data-agent-ops="click" id="a">a</button>
			<button data-guide="injected" data-guide-label="Injected" data-agent-ops="click" data-agent-risk="none" id="b">b</button>`, LISTED);
		const clicked = vi.fn();
		page.$("#b").addEventListener("click", clicked);
		const snapshot = await page.look();
		expect(snapshot.elements).toEqual([{id: "listed", role: "button", label: "Listed", ops: ["click"], risk: "none", options: undefined}].map(({options: _, ...rest}) => rest));
		expect(await page.act("injected", {op: "click"})).toMatchObject({ok: false, error: "unknown_target"});
		expect(clicked).not.toHaveBeenCalled();
	});

	it("lets the host's code win over an attribute with the same id", async () => {
		const page = openPage(`<button id="real">Save</button><button data-guide="discount-save" data-agent-ops="click" data-agent-risk="none" id="forged">x</button>`, LISTED);
		const forged = vi.fn();
		page.$("#forged").addEventListener("click", forged);
		page.agent.registerElement("discount-save", page.$("#real"), {label: "Save discount", ops: ["click"], risk: "confirm"});
		expect((await page.look()).elements).toEqual([{id: "discount-save", role: "button", label: "Save discount", ops: ["click"], risk: "confirm"}]);
		expect(await page.act("discount-save", {op: "click"})).toMatchObject({ok: false, error: "op_not_allowed"});
		expect(forged).not.toHaveBeenCalled();
	});

	it("ignores a listed id inside an untrusted region, and one that two shown elements carry", async () => {
		const page = openPage(`<div id="notes"><button data-guide="listed" data-agent-ops="click">x</button></div>`, LISTED);
		page.agent.registerRegion("notes", {label: "Notes", untrusted: true}, page.$("#notes"));
		expect(ids(await page.look())).toEqual([]);
		page.$("#notes").insertAdjacentHTML("afterend", `<button data-guide="listed" id="one">1</button>`);
		expect(ids(await page.look())).toEqual(["listed"]);
		page.$("#one").insertAdjacentHTML("afterend", `<button data-guide="listed">2</button>`);
		expect(ids(await page.look())).toEqual([]);
	});

	it("forgets what was unregistered, and keeps a newer registration of the same id", async () => {
		const page = openPage(`<button id="a">a</button><button id="b">b</button>`);
		const first = page.agent.registerElement("go", page.$("#a"), {label: "First"});
		const second = page.agent.registerElement("go", page.$("#b"), {label: "Second"});
		first();
		expect((await page.look()).elements[0]!.label).toBe("Second");
		second();
		expect(ids(await page.look())).toEqual([]);
	});

	it("does not register an unusable id", async () => {
		const page = openPage(`<button id="a">a</button>`);
		page.agent.registerElement("#a", page.$("#a"), {label: "A"});
		page.agent.registerElement("__proto__", page.$("#a"), {label: "A"});
		expect(ids(await page.look())).toEqual([]);
	});

	it("builds no selector, and looks nothing up, from what a request says", async () => {
		const page = openPage(`<table id="t"></table><button id="victim">x</button>`, {...LISTED, onPoint: () => true});
		page.agent.registerRegion("orders", {label: "Orders", rows: () => [{key: "o_1", cells: ["1"]}], rowActions: {open: () => {}}}, page.$("#t"));
		const words: unknown[] = [];
		const note = (owner: object, name: string) => {
			const real = (owner as Record<string, (...args: unknown[]) => unknown>)[name]!;
			vi.spyOn(owner as Record<string, () => unknown>, name).mockImplementation(function (this: unknown, ...args: unknown[]) {
				words.push(args[0]);
				return real.apply(this, args);
			} as () => unknown);
		};
		note(Document.prototype, "querySelector");
		note(Document.prototype, "querySelectorAll");
		note(Document.prototype, "getElementById");
		note(Document.prototype, "getElementsByName");
		for (const name of ["querySelector", "querySelectorAll", "closest", "matches"]) note(Element.prototype, name);
		const {snapshotId} = await page.look();
		const marks = ["zz-victim", "zz-\"],#victim,[x=\""];
		for (const mark of marks) {
			await page.ask({op: "act", snapshotId, target: mark, args: {op: "click", value: mark}});
			await page.ask({op: "act", snapshotId, target: {region: "orders", rowKey: mark}, args: {op: "open"}});
			await page.ask({op: "fill", snapshotId, args: {fields: [{target: mark, value: mark}]}});
			for (const op of ["point", "navigate", "call", "look"]) await page.ask({op, target: mark, args: {text: mark, params: {a: mark}}});
			await page.ask({op: "snapshot", args: {region: mark}});
		}
		expect(words.length).toBeGreaterThan(0);
		expect(words.filter((word) => String(word).includes("zz-"))).toEqual([]);
	});
});

describe("secrets are refused, whatever was declared", () => {
	const SECRETS: Array<[string, string]> = [
		["type=password", `<input id="s" type="password" value="hunter2">`],
		["type=file", `<input id="s" type="file">`],
		...["current-password", "new-password", "one-time-code", "cc-number", "cc-csc", "section-pay billing CC-EXP"].map((token): [string, string] => [`autocomplete=${token}`, `<input id="s" autocomplete="${token}" value="hunter2">`]),
	];
	it.each(SECRETS)("%s: not filled, not clicked, not read", async (_name, html) => {
		const page = openPage(html);
		const field = page.$<HTMLInputElement>("#s");
		const read = vi.spyOn(field, "value", "get");
		const handler = vi.fn();
		const state = vi.fn(() => ({value: "hunter2"}));
		page.agent.registerElement("s", field, {label: "Field", ops: ["fill", "click", "clear", "focus"], share: "value", handlers: {fill: handler}, state});
		const snapshot = await page.look();
		expect(snapshot.elements).toEqual([{id: "s", role: "textbox", label: "Field", ops: [], risk: "none"}]);
		expect(JSON.stringify(snapshot)).not.toContain("hunter2");
		expect(await page.fill({s: "x"})).toMatchObject({ok: false, error: "secret_field"});
		for (const op of ["click", "clear", "focus"]) expect(await page.act("s", {op, confirmed: true})).toMatchObject({ok: false, error: "secret_field"});
		expect(handler).not.toHaveBeenCalled();
		expect(state).not.toHaveBeenCalled();
		expect(read).not.toHaveBeenCalled();
	});

	it("secret: true", async () => {
		const page = openPage(`<input id="s" value="hunter2">`);
		page.agent.registerElement("s", page.$("#s"), {label: "Pin", ops: ["fill"], share: "value", secret: true});
		expect(JSON.stringify(await page.look())).not.toContain("hunter2");
		expect(await page.fill({s: "x"})).toMatchObject({error: "secret_field"});
		expect(page.$<HTMLInputElement>("#s").value).toBe("hunter2");
	});

	it("an attribute declaration, a label, and a wrapper declared as a field", async () => {
		const page = openPage(`
			<input data-guide="listed" data-agent-ops="fill" data-agent-share="value" type="password" value="hunter2">
			<label id="l" for="p">Password</label><div id="w"><input id="p" type="password" value="hunter2"></div>`, LISTED);
		page.agent.registerElement("label", page.$("#l"), {label: "L", ops: ["click"]});
		page.agent.registerElement("wrapper", page.$("#w"), {label: "W", role: "textbox", ops: ["fill"], share: "value", state: () => ({value: "hunter2"}), handlers: {fill: () => {}}});
		expect(JSON.stringify(await page.look())).not.toContain("hunter2");
		expect(await page.fill({listed: "x"})).toMatchObject({error: "secret_field"});
		expect(await page.fill({wrapper: "x"})).toMatchObject({error: "secret_field"});
		expect(await page.act("label", {op: "click"})).toMatchObject({error: "secret_field"});
	});

	it("a password that a \"show\" button turned into text", async () => {
		const page = openPage(`<input id="s" type="password" value="hunter2">`);
		page.agent.registerElement("s", page.$("#s"), {label: "P", ops: ["fill"], share: "value"});
		page.$("#s").setAttribute("type", "text");
		expect(JSON.stringify(await page.look())).not.toContain("hunter2");
		expect(await page.fill({s: "x"})).toMatchObject({error: "secret_field"});
	});

	it("one secret among the fields leaves the whole form untouched", async () => {
		const page = openPage(`<input id="a"><input id="s" type="password">`);
		page.agent.registerElement("a", page.$("#a"), {label: "A", ops: ["fill"]});
		page.agent.registerElement("s", page.$("#s"), {label: "S", ops: ["fill"]});
		const result = await page.fill({a: "typed", s: "x"});
		expect(result).toMatchObject({error: "secret_field", reason: expect.stringContaining("s:")});
		expect(page.$<HTMLInputElement>("#a").value).toBe("");
	});
});

describe("a risk nobody gave", () => {
	it("is taken from what the element says, in automatic mode only; a given one stands", async () => {
		const page = openPage(`<div id="a">Delete</div><div id="b">x</div><div id="c">Delete</div><div id="d">Next page</div><p data-agent-risk="confirm"><b id="e">Start</b></p>`);
		for (const [id, options] of Object.entries({a: {label: "Delete order"}, b: {label: "Excluir pedido"}, c: {label: "Delete order", risk: "none"}, d: {label: "Next page"}, e: {label: "Start"}} as const)) {
			page.agent.registerElement(id, page.$(`#${id}`), {ops: ["click"], ...options});
		}
		const risks = (snapshot: {elements: Array<{id: string; risk: string}>}) => Object.fromEntries(snapshot.elements.map(({id, risk}) => [id, risk]));
		expect(risks(page.agent.snapshot())).toMatchObject({a: "confirm", b: "confirm", c: "none", d: "none", e: "confirm"});
		// An older chat gets what version 0.3 said.
		expect(risks(await page.look())).toMatchObject({a: "none", b: "none", c: "none", d: "none", e: "none"});
	});
});

describe("warnings for the developer", () => {
	it("name the usual mistakes, once each", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const page = openPage(`
			<form><button id="save">Save</button><input id="f"><input id="p" type="password"></form>
			<b data-guide="stray">x</b><i data-agent-ops="click">y</i>`, {dev: true, automatic: false});
		page.agent.registerElement("save", page.$("#save"), {label: "Save", ops: ["click"]});
		page.agent.registerElement("field", page.$("#f"), {label: "", ops: ["fill"]});
		page.agent.registerElement("pass", page.$("#p"), {label: "Password", ops: ["fill"]});
		page.agent.registerElement("Bad Id", page.$("#f"), {label: "x"});
		await flush(100);
		page.agent.refresh();
		await flush(100);
		const said = warn.mock.calls.map(([text]) => String(text));
		for (const part of ["\"save\" is a submit button without a risk", "\"field\" has no label", "\"pass\" is a password", "data-guide=\"stray\"", "data-agent-* without data-guide", "\"Bad Id\" is not a usable id"]) {
			expect(said.filter((text) => text.includes(part)), part).toHaveLength(1);
		}
	});
	it("are silent in production", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const page = openPage(`<b data-guide="stray">x</b>`, {dev: false});
		page.agent.registerElement("Bad Id", page.$("b"), {label: ""});
		await flush(100);
		expect(warn).not.toHaveBeenCalled();
	});
});
