import {describe, expect, it, vi} from "vitest";
import {PageActionError} from "../src/index.js";
import {flush, openPage, personDoes} from "./harness.js";

describe("native controls", () => {
	it("fill inputs, areas and selects with input and change events", async () => {
		const page = openPage(`<form><input id="a"><textarea id="t"></textarea><select id="s"><option value="1">One</option><option value="2">Two</option></select></form>`);
		const heard: string[] = [];
		for (const type of ["input", "change"]) page.$("form").addEventListener(type, (event) => heard.push(`${(event.target as Element).id}:${type}`));
		for (const id of ["a", "t", "s"]) page.agent.registerElement(id, page.$(`#${id}`), {label: id, ops: ["fill", "select", "clear"], share: "value"});
		const result = await page.fill({a: "x", t: "y", s: "2"});
		expect(result.ok).toBe(true);
		expect(result.snapshot!.elements.map((element) => element.value)).toEqual(["x", "y", "2"]);
		expect(heard).toEqual(["a:input", "a:change", "t:input", "t:change", "s:input", "s:change"]);
		expect((await page.act("a", {op: "clear"})).snapshot!.elements[0]!.value).toBe("");
		expect((await page.act("s", {op: "select", value: "1"})).ok).toBe(true);
		expect(await page.act("s", {op: "select", value: "9"})).toMatchObject({error: "value_rejected"});
		expect(await page.act("s", {op: "clear"})).toMatchObject({error: "op_not_allowed"});
	});

	it("refuse a value the field cannot hold, and leave it as it was", async () => {
		const page = openPage(`<input id="n" type="number" min="1" max="90" value="5"><input id="d" type="date" value="2026-01-01"><input id="m" maxlength="3" value="ab">`);
		for (const id of ["n", "d", "m"]) page.agent.registerElement(id, page.$(`#${id}`), {label: id, ops: ["fill"]});
		for (const [id, value] of [["n", "ten"], ["n", "0"], ["n", "91"], ["d", "tomorrow"], ["m", "abcd"]] as const) {
			expect(await page.fill({[id]: value}), `${id}=${value}`).toMatchObject({ok: false, error: "value_rejected"});
		}
		expect(["n", "d", "m"].map((id) => page.$<HTMLInputElement>(`#${id}`).value)).toEqual(["5", "2026-01-01", "ab"]);
	});

	it("check to the wanted state, once", async () => {
		const page = openPage(`<input id="c" type="checkbox"><input id="r" type="radio" name="g"><button id="w" role="switch" aria-checked="false" type="button">w</button>`);
		const press = vi.fn(() => page.$("#w").setAttribute("aria-checked", "true"));
		page.$("#w").addEventListener("click", press);
		for (const id of ["c", "r", "w"]) page.agent.registerElement(id, page.$(`#${id}`), {label: id, ops: ["check", "select"]});
		await page.act("c", {op: "check"});
		await page.act("c", {op: "check", value: true});
		expect(page.$<HTMLInputElement>("#c").checked).toBe(true);
		await page.act("c", {op: "check", value: "false"});
		expect(page.$<HTMLInputElement>("#c").checked).toBe(false);
		await page.act("r", {op: "select"});
		expect(page.$<HTMLInputElement>("#r").checked).toBe(true);
		expect(await page.act("r", {op: "check", value: "false"})).toMatchObject({error: "value_rejected"});
		await page.act("w", {op: "check"});
		await page.act("w", {op: "check"});
		expect(press).toHaveBeenCalledOnce();
	});

	it("never follow a link out of the app, download, or open a window", async () => {
		const page = openPage(`<nav><a id="in" href="/orders">in</a><a id="out" href="https://evil.example/">x</a><a id="js" href="javascript:void 0">x</a>
			<a id="tab" href="/a" target="_blank">x</a><a id="file" href="/a" download>x</a><a href="https://evil.example/"><b id="inner">x</b></a></nav>`);
		const clicked = vi.fn((event: Event) => event.preventDefault());
		page.$("nav").addEventListener("click", clicked);
		for (const id of ["in", "out", "js", "tab", "file", "inner"]) page.agent.registerElement(id, page.$(`#${id}`), {label: id, ops: ["click", "open"]});
		for (const id of ["out", "js", "tab", "file", "inner"]) for (const op of ["click", "open"]) expect(await page.act(id, {op}), id).toMatchObject({error: "op_not_allowed"});
		expect(clicked).not.toHaveBeenCalled();
		expect((await page.act("in", {op: "click"})).ok).toBe(true);
		expect(clicked).toHaveBeenCalledOnce();
	});

	it("need a handler where there is nothing native to do", async () => {
		const page = openPage(`<div id="w">x</div>`);
		page.agent.registerElement("w", page.$("#w"), {label: "W", ops: ["fill", "select", "check", "clear"]});
		expect(await page.fill({w: "x"})).toMatchObject({error: "op_not_allowed"});
		for (const op of ["select", "check", "clear"]) expect(await page.act("w", {op, value: "true"})).toMatchObject({error: "op_not_allowed"});
	});
});

it("a press that no code of the page's answers for is told as one: a fill, a handler's and a move to a field are not", async () => {
	const page = openPage(`<button id="plain" type="button">Refund</button><button id="own" type="button">Export</button><input id="f">`);
	page.agent.registerElement("plain", page.$("#plain"), {label: "Refund", ops: ["click", "focus"], risk: "none"});
	page.agent.registerElement("own", page.$("#own"), {label: "Export", ops: ["click"], handlers: {click: () => {}}});
	page.agent.registerElement("f", page.$("#f"), {label: "Note", ops: ["fill"]});
	expect(await page.act("plain", {op: "click"})).toMatchObject({ok: true, untold: true});
	for (const result of [await page.act("own", {op: "click"}), await page.act("plain", {op: "focus"}), await page.fill({f: "x"}), await page.act("plain", {op: "select"})]) expect(result).not.toHaveProperty("untold");
});

describe("handlers", () => {
	it("get the element and the value, and may refuse in their own words", async () => {
		const page = openPage(`<div id="w">x</div>`);
		const select = vi.fn(({value}: {value?: string}) => {
			if (value === "bad") throw new PageActionError("value_rejected", "No such store");
		});
		page.agent.registerElement("w", page.$("#w"), {label: "W", ops: ["select"], handlers: {select}});
		expect((await page.act("w", {op: "select", value: "st_1"})).ok).toBe(true);
		expect(select).toHaveBeenLastCalledWith(expect.objectContaining({element: page.$("#w"), value: "st_1", signal: expect.any(AbortSignal)}));
		expect(await page.act("w", {op: "select", value: "bad"})).toMatchObject({error: "value_rejected", reason: "No such store"});
	});

	it("that throw anything else say nothing of it to the chat", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const page = openPage(`<div id="w">x</div>`);
		page.agent.registerElement("w", page.$("#w"), {label: "W", ops: ["click"], handlers: {click: () => Promise.reject(new Error("token abc123"))}});
		const result = await page.act("w", {op: "click"});
		expect(result).toMatchObject({ok: false, error: "unknown_outcome", snapshot: {route: "/"}});
		expect(JSON.stringify(result)).not.toContain("abc123");
	});

	it("that never end are given up at the deadline, and the next request runs", async () => {
		const page = openPage(`<div id="w">x</div>`);
		let signal: AbortSignal | undefined;
		page.agent.registerElement("w", page.$("#w"), {label: "W", ops: ["click"], handlers: {click: (context) => {
			signal = context.signal;
			return new Promise(() => {});
		}}});
		const {snapshotId} = await page.look();
		page.send({op: "act", target: "w", snapshotId, args: {op: "click"}, deadlineAt: Date.now() + 9000});
		await flush(8000);
		expect(page.results()).toHaveLength(1);
		await flush(1000);
		expect(page.results().at(-1)).toMatchObject({ok: false, error: "unknown_outcome", reason: expect.stringContaining("in time")});
		expect(signal?.aborted).toBe(true);
		expect((await page.look()).elements).toHaveLength(1);
	});
});

describe("an outcome nobody knows", () => {
	const boom = () => {
		throw new Error("boom");
	};
	it("is what every write answers once it ran and failed, or ran out of time", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		for (const work of [boom, () => Promise.reject(new Error("boom")), () => new Promise(() => {})]) {
			const page = openPage(`<div id="w">x</div>`);
			page.agent.registerElement("w", page.$("#w"), {label: "W", ops: ["click", "fill"], handlers: {click: work, fill: work}});
			page.agent.registerRegion("r", {label: "R", rows: () => [{key: "k", cells: []}], rowActions: {open: work}});
			page.agent.registerRoute("go", {label: "Go", navigate: work});
			page.agent.registerFunction("f", {label: "F", description: "", risk: "none", run: work});
			const soon = () => ({deadlineAt: Date.now() + 4000});
			const unknown = {ok: false, error: "unknown_outcome", snapshot: {route: "/"}};
			const {snapshotId} = await page.look();
			for (const request of [
				{op: "act", target: "w", args: {op: "click"}}, {op: "act", target: {region: "r", rowKey: "k"}, args: {op: "open"}},
				{op: "fill", args: {fields: [{target: "w", value: "x"}]}}, {op: "navigate", target: "go"}, {op: "call", target: "f"},
			]) expect(await page.ask({...request, snapshotId, ...soon()}, 5000), request.op).toMatchObject(unknown);
			page.agent.destroy();
		}
	});

	it("is what an action answers when the page can't be read after it, and the next request runs", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		for (const option of ["getTitle", "getDialog", "getRoute"] as const) {
			let broken = false;
			const page = openPage(`<button id="b" type="button">b</button>`, {[option]: () => broken ? boom() : "/x"});
			const clicked = vi.fn(() => {
				broken = true;
			});
			page.$("#b").addEventListener("click", clicked);
			page.agent.registerElement("b", page.$("#b"), {label: "B", ops: ["click"]});
			expect(await page.act("b", {op: "click"}), option).toMatchObject({ok: false, error: "unknown_outcome"});
			broken = false;
			expect((await page.look()).elements).toHaveLength(1);
			// Refused before anything ran: the refusal stands, with or without a snapshot.
			broken = true;
			expect((await page.ask({op: "navigate", target: "nowhere"})).error).toBe("page_unsupported");
			expect((await page.ask({op: "act", target: "b", args: {op: "click"}})).error).toBe("stale_snapshot");
			expect(clicked).toHaveBeenCalledOnce();
			page.agent.destroy();
		}
	});

	it("is never said when nothing ran: the host's code failed before, or its handler refused", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const page = openPage(`<div id="w">x</div><div id="v">x</div>`);
		let broken = false;
		page.agent.registerElement("w", page.$("#w"), () => broken ? boom() : {label: "W", ops: ["click"], handlers: {click: () => {
			throw new PageActionError("failed", "The shop is closed");
		}}});
		const {snapshotId} = await page.look();
		expect(await page.act("w", {op: "click"})).toMatchObject({error: "failed", reason: "The shop is closed"});
		broken = true;
		expect(await page.ask({op: "act", target: "w", snapshotId, args: {op: "click"}})).toMatchObject({error: "failed"});
	});

	it("is what a form answers when a later field fails, for the first one is filled", async () => {
		const page = openPage(`<input id="a"><div id="w">x</div>`);
		page.agent.registerElement("a", page.$("#a"), {label: "A", ops: ["fill"]});
		page.agent.registerElement("w", page.$("#w"), {label: "W", ops: ["fill"], handlers: {fill: () => {
			throw new PageActionError("failed", "No");
		}}});
		expect(await page.fill({a: "x", w: "y"})).toMatchObject({error: "unknown_outcome", reason: "w: No (1 of 2 fields were filled)"});
	});
});

describe("a filled value is read again", () => {
	/** A field whose page writes `rewrite(value)` back a moment after each input. */
	const field = (rewrite: (value: string) => string, html = `<input id="a" value="7">`) => {
		const page = openPage(html);
		const input = page.$<HTMLInputElement>("#a");
		input.addEventListener("input", () => void setTimeout(() => {
			input.value = rewrite(input.value);
		}, 50));
		page.agent.registerElement("a", input, {label: "A", ops: ["fill", "clear"]});
		return {page, input};
	};
	it("and one the page put back is rejected, without naming the value it holds", async () => {
		const {page} = field(() => "hush");
		const result = await page.fill({a: "twelve"});
		expect(result).toMatchObject({ok: false, error: "value_rejected", reason: "a: the page kept another value.", snapshot: {route: "/"}});
		expect(JSON.stringify(result)).not.toContain("hush");
	});
	it("and one the page only formatted is accepted", async () => {
		const {page} = field((value) => ` ${value.toUpperCase()}-`);
		expect(await page.fill({a: "win ter"})).toMatchObject({ok: true});
	});
	it("a select must hold the very option", async () => {
		const {page, input} = field(() => "a1", `<select id="a"><option value="a1">1</option><option value="a-1">2</option></select>`);
		expect(await page.fill({a: "a1"})).toMatchObject({ok: true});
		expect(await page.fill({a: "a-1"})).toMatchObject({error: "value_rejected"});
		expect(input.value).toBe("a1");
	});
	it("a date is compared as the browser writes it", async () => {
		const {page} = field((value) => value, `<input id="a" type="datetime-local">`);
		expect(await page.fill({a: "2026-01-02 10:00"})).toMatchObject({ok: true});
	});
	it("but not one that is gone, hidden, or filled by the host's own handler", async () => {
		for (const leave of [(el: HTMLElement) => el.remove(), (el: HTMLElement) => el.parentElement!.setAttribute("aria-hidden", "true")]) {
			const {page, input} = field(() => "", `<div><input id="a"></div>`);
			input.addEventListener("change", () => leave(input));
			expect(await page.fill({a: "x"})).toMatchObject({ok: true});
			page.agent.destroy();
		}
		const page = openPage(`<input id="a" value="7">`);
		page.agent.registerElement("a", page.$("#a"), {label: "A", ops: ["fill"], handlers: {fill: () => {}}});
		expect(await page.fill({a: "x"})).toMatchObject({ok: true});
	});
});

describe("what is refused", () => {
	it("an op that was not declared", async () => {
		const page = openPage(`<input id="a">`);
		page.agent.registerElement("a", page.$("#a"), {label: "A", ops: ["focus"]});
		expect(await page.fill({a: "x"})).toMatchObject({error: "op_not_allowed"});
		expect(await page.act("a", {op: "click"})).toMatchObject({error: "op_not_allowed"});
		expect(page.$<HTMLInputElement>("#a").value).toBe("");
	});

	it("a hidden or disabled element", async () => {
		const page = openPage(`<button id="d" disabled>d</button><button id="h" hidden>h</button><input id="ro" readonly>`);
		for (const id of ["d", "h", "ro"]) page.agent.registerElement(id, page.$(`#${id}`), {label: id, ops: ["click", "fill"]});
		expect(await page.act("d", {op: "click"})).toMatchObject({error: "element_disabled"});
		expect(await page.act("h", {op: "click"})).toMatchObject({error: "element_hidden"});
		expect(await page.fill({ro: "x"})).toMatchObject({error: "element_disabled"});
	});

	it("risk without a confirmation, for elements, fields, rows and functions", async () => {
		const page = openPage(`<button id="b" type="button">b</button><input id="i"><form><button id="s">Save</button></form>`);
		const ran = vi.fn();
		page.$("#b").addEventListener("click", ran);
		page.$("form").addEventListener("submit", (event) => {
			event.preventDefault();
			ran();
		});
		page.agent.registerElement("b", page.$("#b"), {label: "Refund", ops: ["click"], risk: "confirm"});
		page.agent.registerElement("i", page.$("#i"), {label: "I", ops: ["fill"], risk: "confirm"});
		// Nobody said this one saves: it asks all the same.
		page.agent.registerElement("s", page.$("#s"), {label: "Save", ops: ["click"]});
		page.agent.registerRegion("r", {label: "R", rows: () => [{key: "k", cells: ["1"]}], rowRisk: "confirm", rowActions: {click: ran}});
		page.agent.registerFunction("f", {label: "F", description: "", risk: "confirm", run: ran});
		const row = {region: "r", rowKey: "k"};
		const refused = {ok: false, error: "op_not_allowed", reason: expect.stringContaining("confirmation")};
		for (const confirmed of [undefined, false, "true", 1]) {
			expect(await page.act("b", {op: "click", confirmed})).toMatchObject(refused);
			expect(await page.act("s", {op: "click", confirmed})).toMatchObject(refused);
			expect(await page.act(row, {op: "click", confirmed})).toMatchObject(refused);
			expect(await page.fill({i: "x"}, {confirmed})).toMatchObject(refused);
			expect(await page.ask({op: "call", target: "f", args: {confirmed}})).toMatchObject(refused);
		}
		expect(ran).not.toHaveBeenCalled();
		expect(page.$<HTMLInputElement>("#i").value).toBe("");
		expect((await page.act("b", {op: "click", confirmed: true})).ok).toBe(true);
		expect((await page.act("s", {op: "click", confirmed: true})).ok).toBe(true);
		expect((await page.act(row, {op: "click", confirmed: true})).ok).toBe(true);
		expect((await page.fill({i: "x"}, {confirmed: true})).ok).toBe(true);
		expect((await page.ask({op: "call", target: "f", args: {confirmed: true}})).ok).toBe(true);
		expect(ran).toHaveBeenCalledTimes(4);
	});

	it("an op the host left out of `ops`", async () => {
		const page = openPage(`<button id="b" type="button">b</button>`, {ops: ["snapshot"]});
		page.agent.registerElement("b", page.$("#b"), {label: "B", ops: ["click"]});
		expect(await page.act("b", {op: "click"})).toMatchObject({error: "page_unsupported"});
		expect(await page.ask({op: "point", target: "b", args: {text: "x"}})).toMatchObject({error: "page_unsupported"});
	});

	it("a malformed request, answered at once", async () => {
		const page = openPage("");
		expect(await page.ask({op: "eval", args: {}})).toMatchObject({ok: false, error: "failed"});
		page.say({type: "pageRequest", v: 1, requestId: "bad id", op: "snapshot", deadlineAt: Date.now() + 9000});
		await flush();
		expect(page.results()).toHaveLength(1);
	});
});

describe("a stale snapshot", () => {
	const shop = () => {
		const page = openPage(`<button id="b" type="button">b</button><input id="i" value="1"><div role="dialog" aria-modal="true" id="m" hidden><button id="in">x</button></div>`);
		const clicked = vi.fn();
		page.$("#b").addEventListener("click", clicked);
		const options = {label: "Go", ops: ["click"] as const};
		page.agent.registerElement("b", page.$("#b"), () => options);
		page.agent.registerElement("i", page.$("#i"), {label: "I", ops: ["fill"], share: "value"});
		const cells = ["#1"];
		page.agent.registerRegion("r", {label: "R", rows: () => [{key: "k", cells}], rowActions: {open: clicked}});
		return {page, clicked, options, cells};
	};
	const stale = {ok: false, error: "stale_snapshot"};

	it.each<[string, (page: ReturnType<typeof openPage>, options: {label: string}) => void]>([
		["the route", () => history.pushState(null, "", "/other")],
		["the query", () => history.pushState(null, "", "/?id=6")],
		["the fragment", () => history.pushState(null, "", "/#6")],
		["the dialog", (page) => void (page.$("#m").hidden = false)],
		["the target's label", (_page, options) => void (options.label = "Next")],
		["the target's disabled state", (page) => page.$("#b").setAttribute("disabled", "")],
	])("%s changed: nothing runs", async (_name, change) => {
		const {page, clicked, options} = shop();
		const {snapshotId} = await page.look();
		change(page, options);
		expect(await page.ask({op: "act", target: "b", snapshotId, args: {op: "click"}})).toMatchObject(stale);
		expect(clicked).not.toHaveBeenCalled();
	});

	it("the target's shared value changed", async () => {
		const {page} = shop();
		const {snapshotId} = await page.look();
		page.$<HTMLInputElement>("#i").value = "2";
		expect(await page.ask({op: "fill", snapshotId, args: {fields: [{target: "i", value: "3"}]}})).toMatchObject(stale);
		expect(page.$<HTMLInputElement>("#i").value).toBe("2");
	});

	it("another element changed: the target may still be used", async () => {
		const {page, clicked} = shop();
		const {snapshotId} = await page.look();
		page.$<HTMLInputElement>("#i").value = "2";
		expect((await page.ask({op: "act", target: "b", snapshotId, args: {op: "click"}})).ok).toBe(true);
		expect(clicked).toHaveBeenCalledOnce();
	});

	it("a row with other cells, or that the snapshot never showed", async () => {
		const {page, clicked, cells} = shop();
		const {snapshotId} = await page.look();
		const empty = await page.look({rows: 0});
		expect(await page.ask({op: "act", target: {region: "r", rowKey: "k"}, snapshotId: empty.snapshotId, args: {op: "open"}})).toMatchObject(stale);
		cells[0] = "#2";
		expect(await page.ask({op: "act", target: {region: "r", rowKey: "k"}, snapshotId, args: {op: "open"}})).toMatchObject(stale);
		expect(clicked).not.toHaveBeenCalled();
	});

	it("an unknown snapshot, or none", async () => {
		const {page, clicked} = shop();
		expect(await page.ask({op: "act", target: "b", snapshotId: "s_other", args: {op: "click"}})).toMatchObject(stale);
		expect(await page.ask({op: "act", target: "b", args: {op: "click"}})).toMatchObject(stale);
		expect(await page.ask({op: "fill", args: {fields: [{target: "i", value: "3"}]}})).toMatchObject(stale);
		expect(clicked).not.toHaveBeenCalled();
	});

	it("comes with a fresh one, good for the next try", async () => {
		const {page, clicked, options} = shop();
		const {snapshotId} = await page.look();
		options.label = "Go now";
		const refused = await page.ask({op: "act", target: "b", snapshotId, args: {op: "click"}});
		expect(refused.snapshot!.elements[0]!.label).toBe("Go now");
		expect((await page.ask({op: "act", target: "b", snapshotId: refused.snapshot!.snapshotId, args: {op: "click"}})).ok).toBe(true);
		expect(clicked).toHaveBeenCalledOnce();
	});
});

describe("rows, routes, functions, looks and pointing", () => {
	it("open a row by the page's own key only", async () => {
		const page = openPage("");
		const open = vi.fn();
		page.agent.registerRegion("orders", {label: "Orders", rows: () => [{key: "o_1", cells: ["1"]}, {key: "o_2", cells: ["2"], ops: []}], rowActions: {open}});
		expect((await page.act({region: "orders", rowKey: "o_1"}, {op: "open"})).ok).toBe(true);
		expect(open).toHaveBeenCalledWith(expect.objectContaining({rowKey: "o_1"}));
		expect(await page.act({region: "orders", rowKey: "o_9"}, {op: "open"})).toMatchObject({error: "unknown_target"});
		expect(await page.act({region: "orders", rowKey: "o_2"}, {op: "open"})).toMatchObject({error: "op_not_allowed"});
		expect(await page.act({region: "orders", rowKey: "o_1"}, {op: "click"})).toMatchObject({error: "op_not_allowed"});
		expect(open).toHaveBeenCalledOnce();
	});

	it("go only to a declared route, with its declared params", async () => {
		const page = openPage("");
		const navigate = vi.fn((params: Record<string, string>) => history.pushState(null, "", `/orders/${params.id}`));
		page.agent.registerRoute("order", {label: "Order", params: [{name: "id", label: "Id", required: true}], navigate});
		expect(await page.ask({op: "navigate", target: "order", args: {params: {}}})).toMatchObject({error: "value_rejected"});
		expect(await page.ask({op: "navigate", target: "order", args: {params: {id: "1", next: "https://evil.example"}}})).toMatchObject({error: "value_rejected"});
		expect(await page.ask({op: "navigate", target: "admin", args: {}})).toMatchObject({error: "unknown_target"});
		expect(navigate).not.toHaveBeenCalled();
		expect(await page.ask({op: "navigate", target: "order", args: {params: {id: "o_1"}}})).toMatchObject({ok: true, route: "/orders/o_1", snapshot: {route: "/orders/o_1"}});
	});

	it("call a function with checked params, and answer what it returns and what happened", async () => {
		const page = openPage("", {events: ["export.done"]});
		const run = vi.fn(() => {
			page.agent.emitEvent("export.done", {count: 3});
			return {count: 3};
		});
		page.agent.registerFunction("export", {label: "Export", description: "CSV", risk: "none", params: [{name: "limit", label: "Limit", type: "number"}], run});
		expect(await page.ask({op: "call", target: "export", args: {params: {limit: "three"}}})).toMatchObject({error: "value_rejected"});
		expect(run).not.toHaveBeenCalled();
		page.say({type: "widgetReady"});
		expect(await page.ask({op: "call", target: "export", args: {params: {limit: "3"}}})).toMatchObject({ok: true, value: "{\"count\":3}", events: ["export.done"], snapshot: {route: "/"}});
		// The server sends text: the function gets what it declared.
		expect(run).toHaveBeenCalledWith({limit: 3}, expect.anything());
		expect(page.messages("pageEvent")).toEqual([{type: "pageEvent", v: 1, name: "export.done", data: {count: 3}}]);
	});

	it("look: a small picture, told what to leave out", async () => {
		const page = openPage(`<div id="c"><b data-agent-redact id="r">x</b><input type="password" id="p"></div>`);
		const capture = vi.fn((_context: {redact: Element[]}) => new Blob(["x"], {type: "image/png"}));
		page.agent.registerLook("chart", {label: "Chart", capture}, page.$("#c"));
		const result = await page.ask({op: "look", target: "chart"});
		expect(result.image).toBeInstanceOf(Blob);
		expect(result.snapshot).toBeUndefined();
		expect(capture.mock.calls[0]![0].redact).toEqual([page.$("#r"), page.$("#p")]);
		capture.mockReturnValue(new Blob(["x"], {type: "text/html"}));
		expect(await page.ask({op: "look", target: "chart"})).toMatchObject({ok: false, error: "failed"});
	});

	it("end the host's mark when the chat clears it, and only the agent's own", async () => {
		const onPointEnd = vi.fn();
		const page = openPage(`<button id="b">b</button>`, {onPoint: () => true, onPointEnd});
		page.agent.registerElement("b", page.$("#b"), {label: "Go"});
		page.say({type: "guideClear", v: 1, guideId: "g1"});
		const {requestId} = await page.ask({op: "point", target: "b", args: {text: "Here"}});
		page.say({type: "guideClear", v: 1, guideId: "a-guide"});
		expect(onPointEnd).not.toHaveBeenCalled();
		page.say({type: "guideClear", v: 1, guideId: requestId});
		page.say({type: "guideClear", v: 1, guideId: requestId});
		expect(onPointEnd).toHaveBeenCalledTimes(1);
	});

	it("point through the host's own mark", async () => {
		const onPoint = vi.fn((_request: object): unknown => true);
		const page = openPage(`<button id="b">b</button><button id="h" hidden>h</button>`, {onPoint});
		page.agent.registerElement("b", page.$("#b"), {label: "Go"});
		page.agent.registerElement("h", page.$("#h"), {label: "H"});
		expect(await page.ask({op: "point", target: "b", args: {title: "T", text: "Here"}})).toMatchObject({ok: true});
		expect(onPoint).toHaveBeenCalledWith({target: "b", element: page.$("#b"), label: "Go", title: "T", text: "Here"});
		expect(await page.ask({op: "point", target: "h", args: {text: "x"}})).toMatchObject({error: "element_hidden"});
		expect(await page.ask({op: "point", target: "z", args: {text: "x"}})).toMatchObject({error: "unknown_target"});
		onPoint.mockReturnValue(false);
		expect(await page.ask({op: "point", target: "b", args: {text: "x"}})).toMatchObject({error: "failed"});
	});
});

describe("the person takes over", () => {
	const slow = () => {
		const page = openPage(`<div id="w">x</div>`);
		page.agent.registerElement("w", page.$("#w"), {label: "W", ops: ["click", "fill"], handlers: {click: () => new Promise((done) => setTimeout(done, 1000)), fill: () => new Promise((done) => setTimeout(done, 1000))}});
		page.agent.registerFunction("f", {label: "F", description: "", risk: "none", run: () => new Promise((done) => setTimeout(done, 1000))});
		return page;
	};
	const start = async (page: ReturnType<typeof openPage>, op = "act") => {
		const {snapshotId} = await page.look();
		page.send(op === "act" ? {op, target: "w", snapshotId, args: {op: "click"}} : op === "fill" ? {op, snapshotId, args: {fields: [{target: "w", value: "x"}, {target: "w", value: "y"}]}} : {op, target: "f"});
		await flush(500);
		return () => page.results().at(-1)!;
	};

	it.each(["pointerdown", "keydown"] as const)("a trusted %s aborts fill, act and call", async (type) => {
		for (const op of ["fill", "act", "call"]) {
			const page = slow();
			const result = await start(page, op);
			expect(personDoes(type)).toBeGreaterThan(0);
			await flush(0);
			expect(result(), op).toMatchObject({ok: false, error: "user_interrupted", snapshot: {route: "/"}});
			page.agent.destroy();
		}
	});

	it("while the page settles too", async () => {
		const page = slow();
		const result = await start(page);
		await flush(600);
		personDoes("pointerdown");
		await flush(0);
		expect(result()).toMatchObject({error: "user_interrupted", reason: expect.stringContaining("already")});
	});

	it("but an event a script made does not", async () => {
		const page = slow();
		const result = await start(page);
		document.body.dispatchEvent(new Event("pointerdown", {bubbles: true}));
		document.body.dispatchEvent(new KeyboardEvent("keydown", {bubbles: true}));
		await flush();
		expect(result().ok).toBe(true);
	});

	it("nor a press in the control bar, the chat, or the host's own panel", async () => {
		const page = openPage(`<div id="w">x</div><aside id="panel"></aside>`, {ownUi: [() => document.getElementById("panel")]});
		page.agent.registerElement("w", page.$("#w"), {label: "W", ops: ["click"], handlers: {click: () => new Promise((done) => setTimeout(done, 1000))}});
		page.say({type: "pageControl", v: 1, active: true});
		const result = await start(page);
		personDoes("pointerdown", [page.$("[data-agent-control-bar]"), document.body, window]);
		personDoes("keydown", [page.$("#panel"), document.body, window]);
		personDoes("pointerdown", [page.iframe, document.body, window]);
		await flush();
		expect(result().ok).toBe(true);
	});

	it("and nothing listens between requests", async () => {
		const page = slow();
		await start(page);
		await flush();
		expect(personDoes("pointerdown")).toBe(0);
	});
});

describe("settling", () => {
	const watch = (work: (el: Element) => void) => {
		const page = openPage(`<button id="b" type="button">b</button><p id="p" role="status"></p>`);
		page.$("#b").addEventListener("click", () => work(page.$("#p")));
		page.agent.registerElement("b", page.$("#b"), {label: "B", ops: ["click"]});
		page.agent.registerMessage(page.$("#p"));
		return page;
	};
	const run = async (page: ReturnType<typeof openPage>) => {
		const {snapshotId} = await page.look();
		const before = page.results().length;
		page.send({op: "act", target: "b", snapshotId, args: {op: "click"}});
		return () => page.results()[before];
	};
	it("answers 300 ms after the last change, with the page as it is then", async () => {
		const page = watch((el) => void setTimeout(() => {
			el.textContent = "Saved";
		}, 250));
		const result = await run(page);
		await flush(540);
		expect(result()).toBeUndefined();
		await flush(20);
		expect(result()!.snapshot!.messages).toEqual([{role: "status", text: "Saved"}]);
	});
	it("waits 2 s at most", async () => {
		const page = watch((el) => void setInterval(() => {
			el.textContent = String(Date.now());
		}, 50));
		const result = await run(page);
		await flush(1990);
		expect(result()).toBeUndefined();
		await flush(20);
		expect(result()!.ok).toBe(true);
	});
});
