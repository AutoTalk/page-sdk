// @ts-expect-error -- its package.json hides its own types
import {computeAccessibleName} from "dom-accessibility-api";
import {describe, expect, it} from "vitest";
import {controlRole} from "../src/automatic.js";
import {Namer, nameOf} from "../src/names.js";
import {fitPageSnapshot, shapePageSnapshot, utf8Bytes} from "../src/protocol.js";

/** The element marked `data-t`, named by us and by the rules browsers follow. */
function names(html: string, before = "") {
	document.body.innerHTML = html;
	const el = document.querySelector("[data-t]")!;
	const skip = (node: Element) => node.hasAttribute("data-agent-redact");
	const {text, icon} = nameOf(el, controlRole(el)!, new Namer(skip), skip, before);
	return {ours: text, icon, theirs: (computeAccessibleName(el) as string).replace(/\s+/gu, " ").trim()};
}

describe("names are the ones assistive technology says", () => {
	it.each([
		["a button's words", `<button data-t>Save <b>now</b></button>`, "Save now"],
		["a button's label over its words", `<button data-t aria-label="Close the order">x</button>`, "Close the order"],
		["a button named by other elements", `<i id="a">Delete</i><i id="b">order 7</i><button data-t aria-labelledby="a b">x</button>`, "Delete order 7"],
		["a button with a picture", `<button data-t><img src="data:," alt="Print"></button>`, "Print"],
		["a button with a drawing that has a title", `<button data-t><svg><title>Search</title><path/></svg></button>`, "Search"],
		["a button with only a tooltip", `<button data-t title="Refresh"><svg aria-hidden="true"/></button>`, "Refresh"],
		["a decoration left out", `<button data-t><span aria-hidden="true">★</span> Favourite</button>`, "Favourite"],
		["a link", `<a data-t href="/x">Orders</a>`, "Orders"],
		["a field and its label", `<label for="f">Code</label><input data-t id="f">`, "Code"],
		["a field inside its label", `<label>Code <input data-t></label>`, "Code"],
		["a field with two labels", `<label for="f">Code</label><label for="f">of the discount</label><input data-t id="f">`, "Code of the discount"],
		["a field with a title", `<input data-t title="Year">`, "Year"],
		["a choice", `<label for="f">Store</label><select data-t id="f"><option>Downtown</option></select>`, "Store"],
		["a tick after its box", `<label><input data-t type="checkbox"> Gift wrap</label>`, "Gift wrap"],
		["a submit button of the old kind", `<input data-t type="submit" value="Send">`, "Send"],
		["one without words of its own", `<input data-t type="submit">`, "Submit"],
		["a picture that submits", `<input data-t type="image" alt="Buy" src="data:,">`, "Buy"],
		["a switch and its label", `<label for="s">Open</label><button data-t id="s" role="switch" aria-checked="false"></button>`, "Open"],
		["a tab", `<div data-t role="tab">Rules</div>`, "Rules"],
		["a menu entry", `<div data-t role="menuitem">Duplicate</div>`, "Duplicate"],
		["a named dropdown, never by what is chosen in it", `<button data-t role="combobox" aria-label="Store">Downtown</button>`, "Store"],
	])("%s", (_what, html, expected) => {
		const {ours, theirs, icon} = names(html);
		expect(ours).toBe(expected);
		expect(theirs).toBe(expected);
		expect(icon).toBe(false);
	});
});

describe("where somebody else could have said it, what people see comes first", () => {
	it.each([
		["a label for a button names nothing", `<p>Nice! <label for="d">Close</label></p><button data-t id="d">Delete account</button>`, "Delete account"],
		["an id twice on the page: the nearest one", `<p id="n">Close</p><div><button data-t aria-labelledby="n"><i id="n">Delete account</i></button></div>`, "Delete account"],
		["a name that is not in the button's own words stands beside them", `<button data-t aria-label="Close">Delete account</button>`, "Delete account (Close)"],
		["a field's nearest label, not the first one on the page", `<p><label for="f">Send me the news</label></p><form><label for="f">Delete all my data</label><input data-t id="f" type="checkbox"></form>`, "Delete all my data"],
		["a label for an id twice on the page: of the nearest field", `<form><input id="f"></form><div><label for="f">CPF</label><input data-t id="f"></div>`, "CPF"],
	])("%s", (_what, html, expected) => {
		expect(names(html).ours).toBe(expected);
	});
});

describe("where the page says no more than that, we look further", () => {
	it.each([
		["one icon set", `<button data-t><svg class="lucide lucide-trash-2 h-4 w-4"><path/></svg></button>`, "trash-2"],
		["another", `<button data-t><i class="fa-solid fa-fw fa-pen-to-square"></i></button>`, "pen-to-square"],
		["one that marks its pictures for tests", `<button data-t><svg data-testid="DeleteForeverIcon"><path/></svg></button>`, "delete-forever"],
		["a sprite", `<button data-t><svg><use href="/icons.svg#icon-download"></use></svg></button>`, "download"],
		["none", `<button data-t><svg class="h-4 w-4"><path/></svg></button>`, ""],
	])("a button with only an icon, from %s", (_what, html, expected) => {
		const {ours, icon, theirs} = names(html);
		expect(theirs).toBe("");
		expect({ours, icon}).toEqual({ours: expected, icon: expected !== ""});
	});
	it("a field is called by its placeholder, or by the words in front of it", () => {
		expect(names(`<input data-t placeholder="Search orders">`, "Phone").ours).toBe("Search orders");
		expect(names(`<div>Phone</div><input data-t>`, "Phone").ours).toBe("Phone");
		expect(names(`<label for="f">Code</label><input data-t id="f">`, "Phone").ours).toBe("Code");
	});
	it("a private part names nothing, and a key in a name is hidden", () => {
		expect(names(`<label for="f" data-agent-redact>Ana's phone</label><input data-t id="f">`).ours).toBe("");
		expect(names(`<button data-t>Copy <i data-agent-redact>12345</i></button>`).ours).toBe("Copy");
		expect(names(`<button data-t>4111 1111 1111 1111</button>`).ours).toBe("[hidden]");
	});
});

describe("a snapshot of an automatic page that is too big", () => {
	it("loses the end of the part and what stands only there, keeps the menu, and names nothing that is gone", () => {
		const button = (id: string) => ({id, auto: true, role: "button", label: "x".repeat(100), ops: ["click"], risk: "none"});
		const big = shapePageSnapshot({
			snapshotId: "s", route: "/",
			elements: [button("nav"), {id: "own", role: "button", label: "Mine", ops: ["click"]}, ...Array.from({length: 100}, (_, i) => button(`b-${i}`))],
			page: {
				part: 1, parts: ["All"], menu: [[{id: "nav"}]],
				lines: [["first", {id: "own"}], ...Array.from({length: 100}, (_, i) => [`${i} ${"é".repeat(90)}`, {id: `b-${i}`}]), [{id: "nav"}, {id: "own"}]],
			},
		})!;
		const fitted = fitPageSnapshot(big);
		expect(utf8Bytes(fitted)).toBeLessThanOrEqual(24 * 1024);
		expect(utf8Bytes(fitted)).toBeGreaterThan(22 * 1024);
		expect(fitted.truncated).toBe(true);
		const ids = fitted.elements.map(({id}) => id);
		expect(ids.slice(0, 3)).toEqual(["nav", "own", "b-0"]);
		expect(ids).not.toContain("b-99");
		const named = [...fitted.page!.menu, ...fitted.page!.lines].flat().flatMap((piece) => typeof piece === "string" ? [] : [piece.id]);
		expect(new Set(named)).toEqual(new Set(ids));
		expect(shapePageSnapshot(fitted)).toEqual(fitted);
	});
});
