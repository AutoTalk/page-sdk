import {describe, expect, it, vi} from "vitest";
import {createPageAgent} from "../src/index.js";
import {CHAT, flush, openPage} from "./harness.js";

const button = (options: Parameters<typeof openPage>[1] = {}) => {
	const page = openPage(`<button id="b" type="button">b</button>`, options);
	const clicked = vi.fn();
	page.$("#b").addEventListener("click", clicked);
	page.agent.registerElement("b", page.$("#b"), {label: "B", ops: ["click"]});
	return {page, clicked};
};

describe("who may ask", () => {
	it("only the chat's window, at its exact origin", async () => {
		const {page} = button();
		const request = {type: "pageRequest", v: 1, requestId: "r", op: "snapshot", deadlineAt: Date.now() + 9000};
		page.say(request, {source: window});
		page.say(request, {source: null});
		page.say(request, {origin: "https://evil.example"});
		page.say(request, {origin: `${CHAT}.evil.example`});
		page.say(request, {origin: "null"});
		page.say({type: "pageControl", v: 1, active: true}, {origin: "https://evil.example"});
		await flush();
		expect(page.sent).toEqual([]);
		expect(document.querySelector("[data-agent-control-bar]")).toBeNull();
		page.say(request);
		await flush();
		expect(page.sent).toHaveLength(1);
	});

	it("and every answer goes to that origin, never to *", async () => {
		const {page} = button();
		page.say({type: "widgetReady"});
		await page.look();
		page.agent.stop();
		await flush();
		expect(page.sent.length).toBeGreaterThan(2);
		expect(new Set(page.sent.map((entry) => entry.origin))).toEqual(new Set([CHAT]));
	});

	it("refuses an origin that is not exact", () => {
		for (const chatOrigin of ["*", "", "https://chat.example.com/", "chat.example.com", "javascript:alert(1)", "null"]) {
			expect(() => createPageAgent({getChatWindow: () => null, chatOrigin}), chatOrigin).toThrow();
		}
		expect(() => createPageAgent({chatOrigin: CHAT})).toThrow();
	});

	it("leaves the older bridge's messages to the host", async () => {
		const {page} = button();
		const host = vi.fn();
		window.addEventListener("message", host);
		const older = [{type: "guideHighlight", v: 1, guideId: "g", anchor: "b", step: 1, total: 1, title: "", text: ""}, {type: "guideClear", v: 1}, {type: "sessionExpired"}, {type: "closeChat"}, {type: "widgetReady"}, "text", null];
		for (const message of older) page.say(message);
		await flush();
		expect(host).toHaveBeenCalledTimes(older.length);
		expect(page.sent.map((entry) => entry.message.type)).toEqual(["pageCapabilities"]);
		window.removeEventListener("message", host);
	});
});

describe("capabilities", () => {
	it("are sent after each widgetReady, and when they change", async () => {
		const {page} = button({onPoint: () => true, events: ["saved"]});
		await flush();
		expect(page.sent).toEqual([]);
		page.say({type: "widgetReady"});
		await flush();
		expect(page.messages("pageCapabilities")).toEqual([{type: "pageCapabilities", v: 1, tabId: page.agent.tabId, ops: ["snapshot", "point", "fill", "act"], automatic: true, routes: [], functions: [], looks: [], events: ["saved"]}]);

		const route = {label: "Orders", params: [{name: "page", label: "Page", type: "number" as const}], navigate: () => {}};
		const unregister = page.agent.registerRoute("orders", () => route);
		page.agent.registerFunction("export", {label: "Export", description: "CSV", risk: "confirm", run: () => {}});
		page.agent.registerLook("chart", {label: "Chart", capture: () => new Blob()});
		await flush();
		expect(page.messages("pageCapabilities")).toHaveLength(2);
		expect(page.messages("pageCapabilities")[1]).toMatchObject({
			ops: ["snapshot", "point", "navigate", "fill", "act", "call", "look"],
			routes: [{id: "orders", label: "Orders", params: [{name: "page", label: "Page", required: false}]}],
			functions: [{name: "export", label: "Export", description: "CSV", params: [], risk: "confirm"}],
			looks: [{id: "chart", label: "Chart"}],
		});
		page.agent.refresh();
		await flush();
		expect(page.messages("pageCapabilities")).toHaveLength(2);
		route.label = "Pedidos";
		page.agent.refresh();
		await flush();
		expect(page.messages("pageCapabilities")[2]).toMatchObject({routes: [{label: "Pedidos"}]});
		unregister();
		await flush();
		expect(page.messages("pageCapabilities")[3]).toMatchObject({routes: []});
		page.say({type: "widgetReady"});
		await flush();
		expect(page.messages("pageCapabilities")).toHaveLength(5);
	});
	it("do not change with what is mounted, or by registering again at once", async () => {
		const {page} = button();
		page.say({type: "widgetReady"});
		await flush();
		const off = page.agent.registerElement("x", page.$("#b"), {label: "X", ops: ["click"]});
		off();
		page.agent.registerElement("x", page.$("#b"), {label: "X", ops: ["click"]});
		await flush();
		expect(page.messages("pageCapabilities")).toHaveLength(1);
	});
});

describe("one request at a time", () => {
	it("in order", async () => {
		const page = openPage("");
		const steps: string[] = [];
		for (const name of ["one", "two"]) {
			page.agent.registerFunction(name, {label: name, description: "", risk: "none", run: async () => {
				steps.push(`${name} starts`);
				await new Promise((done) => setTimeout(done, 100));
				steps.push(`${name} ends`);
			}});
		}
		page.send({op: "call", target: "one"});
		page.send({op: "call", target: "two"});
		page.send({op: "snapshot"});
		await flush(5000);
		expect(steps).toEqual(["one starts", "one ends", "two starts", "two ends"]);
		expect(page.results().map((result) => result.requestId)).toEqual(["r_1", "r_2", "r_3"]);
	});

	it("one past its deadline is not run, also when it waited too long", async () => {
		const {page, clicked} = button();
		page.agent.registerFunction("slow", {label: "S", description: "", risk: "none", run: () => new Promise((done) => setTimeout(done, 3000))});
		const {snapshotId} = await page.look();
		const click = {op: "act", target: "b", snapshotId, args: {op: "click"}};
		expect(await page.ask({...click, deadlineAt: Date.now()})).toMatchObject({ok: false, error: "failed"});
		page.send({op: "call", target: "slow"});
		page.send({...click, deadlineAt: Date.now() + 1000});
		await flush(6000);
		expect(page.results().at(-1)).toMatchObject({ok: false, error: "failed", reason: expect.stringContaining("over")});
		expect(clicked).not.toHaveBeenCalled();
	});

	it("a repeated id answers the first result again and runs nothing", async () => {
		const {page, clicked} = button();
		const {snapshotId} = await page.look();
		const click = {op: "act", target: "b", snapshotId, args: {op: "click"}, requestId: "same"};
		page.send(click);
		page.send(click);
		await flush();
		page.send({...click, args: {op: "click", confirmed: true}});
		page.send({op: "eval", requestId: "same"});
		await flush();
		const answers = page.results().filter((result) => result.requestId === "same");
		expect(answers).toHaveLength(4);
		expect(new Set(answers.map((answer) => answer.snapshot!.snapshotId)).size).toBe(1);
		expect(clicked).toHaveBeenCalledOnce();
	});

	it("a flood is refused, not queued", async () => {
		const {page} = button();
		for (let i = 0; i < 30; i += 1) page.send({op: "snapshot"});
		await flush();
		expect(page.results().filter((result) => result.error === "failed")).toHaveLength(10);
	});
});

describe("Stop", () => {
	it("aborts, refuses what waits and what comes, and tells the chat, until the chat takes control again", async () => {
		const {page, clicked} = button();
		page.agent.registerFunction("slow", {label: "S", description: "", risk: "none", run: () => new Promise((done) => setTimeout(done, 1000))});
		const {snapshotId} = await page.look();
		const click = {op: "act", target: "b", snapshotId, args: {op: "click"}};
		page.send({op: "call", target: "slow"});
		page.send(click);
		await flush(100);
		page.agent.stop();
		await flush();
		expect(page.messages("pageStop")).toEqual([{type: "pageStop", v: 1}]);
		// The function had begun, and may still go through on the page's server: never "stopped", which says nothing was done.
		expect(page.results().slice(1).map((result) => result.error)).toEqual(["unknown_outcome", "stopped"]);
		expect(page.results()[1]!.reason).toContain("pressed Stop");
		expect(await page.ask(click)).toMatchObject({error: "stopped"});
		expect((await page.look()).route).toBe("/");
		expect(clicked).not.toHaveBeenCalled();
		page.say({type: "pageControl", v: 1, active: true});
		expect((await page.ask(click)).ok).toBe(true);
	});
	it("refuses what was waiting even when control is back before its turn", async () => {
		const {page, clicked} = button();
		page.agent.registerFunction("slow", {label: "S", description: "", risk: "none", run: () => new Promise((done) => setTimeout(done, 1000))});
		const {snapshotId} = await page.look();
		page.send({op: "call", target: "slow"});
		page.send({op: "act", target: "b", snapshotId, args: {op: "click"}});
		await flush(100);
		page.agent.stop();
		page.say({type: "pageControl", v: 1, active: true});
		await flush();
		expect(page.results().at(-1)).toMatchObject({error: "stopped"});
		expect(clicked).not.toHaveBeenCalled();
	});
	it("after destroy nothing is heard or sent, and start works again", async () => {
		const {page} = button();
		page.agent.destroy();
		page.send({op: "snapshot"});
		await flush();
		expect(page.sent).toEqual([]);
		page.agent.start();
		expect((await page.look()).elements).toHaveLength(1);
	});
});

describe("control bar", () => {
	const bar = () => document.querySelector("[data-agent-control-bar]")?.shadowRoot ?? null;
	it("shows and hides as the chat says, with the host's words, and stops", async () => {
		const onControl = vi.fn();
		const {page} = button({onControl, labels: () => ({stop: "Parar"})});
		page.say({type: "pageControl", v: 1, active: true, minimize: true});
		await flush(100);
		expect(bar()!.querySelector("[role=region]")!.getAttribute("aria-label")).toBe("Assistant control");
		expect(bar()!.querySelector("[role=status]")!.textContent).toBe("The assistant is using this page");
		expect(bar()!.querySelector(".dot + [aria-hidden]")!.textContent).toBe("The assistant is using this page");
		const stop = bar()!.querySelector("button")!;
		expect(stop.textContent).toBe("Parar");
		expect(onControl).toHaveBeenLastCalledWith({active: true, minimize: true});
		stop.click();
		expect(bar()).toBeNull();
		expect(page.messages("pageStop")).toHaveLength(1);
		expect(onControl).toHaveBeenLastCalledWith({active: false});
		page.say({type: "pageControl", v: 1, active: true});
		page.say({type: "pageControl", v: 1, active: false});
		expect(bar()).toBeNull();
	});
	it("moves only for people who did not ask for less motion", () => {
		const {page} = button();
		page.say({type: "pageControl", v: 1, active: true});
		const css = bar()!.querySelector("style")!.textContent!;
		expect(css.indexOf("animation:")).toBeGreaterThan(css.indexOf("prefers-reduced-motion: no-preference"));
	});
	it("can be the host's own, or off", () => {
		const own = {show: vi.fn(), hide: vi.fn(), element: null};
		const {page} = button({controlBar: () => own});
		page.say({type: "pageControl", v: 1, active: true});
		expect(own.show).toHaveBeenCalledOnce();
		page.agent.destroy();
		const off = button({controlBar: false});
		off.page.say({type: "pageControl", v: 1, active: true});
		expect(bar()).toBeNull();
	});
});
