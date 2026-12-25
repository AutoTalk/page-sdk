import {describe, expect, it, vi} from "vitest";
import {flush, openPage} from "./harness.js";

describe("what the developer is told of a page nobody declared", () => {
	const warned = async (html: string, options = {}) => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const page = openPage(html, {dev: true, ...options});
		await flush();
		page.agent.snapshot();
		page.agent.snapshot();
		return warn.mock.calls.map(([message]) => String(message));
	};
	it("a button and a field without a name, once each, with where to find them", async () => {
		const said = await warned(`<button type="button" class="kebab"><svg/></button><input id="x"><button type="button">Save</button>`);
		expect(said).toHaveLength(2);
		expect(said[0]).toMatch(/A button has no name.*asks each time.*aria-label: <button type="button" class="kebab">/u);
		expect(said[1]).toMatch(/A field has no name.*<input id="x">/u);
	});
	it("nothing of marks that work by themselves; of those that need an id in the list, that they do nothing", async () => {
		expect(await warned(`<div data-agent-risk="confirm" data-agent-secret><a href="/a" data-guide="nav-a">A</a></div><p data-agent-redact>x</p>`)).toEqual([]);
		expect(await warned(`<button type="button" data-guide="go" data-agent-ops="click">Go</button>`)).toEqual([expect.stringMatching(/data-guide="go".*not in attributeIds/u)]);
	});
	it("that HTML can't call a part harmless, once", async () => {
		const html = `<p data-agent-risk="none">Late: <button type="button">Show</button></p><p data-agent-risk="none">Paid</p>`;
		expect(await warned(html)).toEqual([expect.stringMatching(/data-agent-risk="none" does nothing.*registerHarmless/u)]);
	});
	it("with automatic mode off, as before", async () => {
		expect(await warned(`<a href="/a" data-guide="nav-a">A</a><button type="button"><svg/></button>`, {automatic: false})).toEqual([expect.stringMatching(/nav-a.*not in attributeIds/u)]);
	});
});
