/** What a person would call a thing on the page: its accessible name, near enough, from what is shown. */
import {drawnChildrenOf, isFieldRole, isShownHere, isTag} from "./dom.js";
import {all, attr, contains, first, parentOf, rootOf, styleOf, tagOf, textOf, typeOf, upFrom} from "./nodes.js";
import type {PageElementRole} from "./protocol.js";
import {hideSecrets, plainWords} from "./secretText.js";

const NOT_TEXT = new Set(["script", "style", "template", "noscript", "object", "embed", "canvas", "iframe", "input", "select", "textarea", "datalist"]);

export function oneSpace(text: string): string {
	return text.replace(/\s+/gu, " ").trim();
}
/** What a drawing says of itself. */
export function drawingTitle(el: Element): string {
	const title = first(el, ":scope > title");
	return title ? oneSpace(textOf(title)) : "";
}

/** The words shown inside `root`, with what its pictures say of themselves; at most about `max` characters. */
export function wordsIn(root: Element, skip: (el: Element) => boolean, max = 300): string {
	let words = "";
	const add = (more: string) => {
		words += more;
	};
	const visit = (node: Node): void => {
		if (words.length > max) return;
		if (typeOf(node) === 3) {
			add(node.nodeValue ?? "");
			return;
		}
		if (typeOf(node) !== 1) return;
		const el = node as Element;
		if (NOT_TEXT.has(tagOf(el)) || (el !== root && !isTag(el, "slot") && (skip(el) || !isShownHere(el)))) return;
		if (isTag(el, "img")) add(` ${el.alt} `);
		else if (tagOf(el) === "svg") add(` ${attr(el, "aria-label") ?? drawingTitle(el)} `);
		else if (tagOf(el) === "br") add(" ");
		else {
			const apart = flowOf(el) !== "inline";
			if (apart) add(" ");
			drawnChildrenOf(el).forEach(visit);
			if (apart) add(" ");
		}
	};
	visit(root);
	return oneSpace(words);
}

/** How an element stands among its neighbours: in the same words, beside them, or on lines of its own. */
export function flowOf(el: Element): "inline" | "beside" | "block" {
	const style = styleOf(el);
	const display = style?.display ?? "";
	// "0" and "late" with a margin between are two words. (A padding is no gap: a found word is often painted with one.)
	if (display === "inline" && (parseFloat(style!.marginLeft) > 0 || parseFloat(style!.marginRight) > 0)) return "beside";
	if (display === "inline" || display === "contents" || display === "") return "inline";
	return display.startsWith("inline") ? "beside" : "block";
}

/**
 * Whether `el` is in a part that is not to be read. A name can come from anywhere on the page, so its parents count; those of
 * the slot it is drawn in as well.
 */
export function isWithheld(el: Element, skip: (el: Element) => boolean): boolean {
	for (const node of upFrom(el)) if (skip(node)) return true;
	return false;
}

/**
 * Of several that claim to name one thing, those nearest to it. HTML that other people wrote can hold a label for any id, and
 * the same id once more.
 */
function nearestTo<T extends Element>(el: Element, claiming: readonly T[]): readonly T[] {
	if (claiming.length < 2) return claiming;
	for (let box: Element | null = el; box; box = parentOf(box)) {
		const around = box;
		const inside = claiming.filter((one) => contains(around, one));
		if (inside.length) return inside;
	}
	return claiming;
}

/**
 * Finds what names one element after another, each kind of name looked for once in a page: an element's own `labels` would
 * search all of it again, and on one with thousands of rows that alone takes seconds.
 */
export class Namer {
	private readonly ids = new Map<Node, Map<string, Element[]>>();
	private readonly labels = new Map<Node, Map<Element, HTMLLabelElement[]>>();

	constructor(private readonly skip: (el: Element) => boolean) {}

	private withId(root: Node, id: string): readonly Element[] {
		let ids = this.ids.get(root);
		if (!ids) {
			this.ids.set(root, ids = new Map());
			for (const el of all(root, "[id]")) {
				const own = attr(el, "id")!;
				const same = ids.get(own);
				if (same) same.push(el);
				else ids.set(own, [el]);
			}
		}
		return ids.get(id) ?? [];
	}
	/** Every label that is for it, whoever wrote that. */
	private labelsOf(el: Element): readonly HTMLLabelElement[] {
		const root = rootOf(el);
		let labels = this.labels.get(root);
		if (!labels) {
			this.labels.set(root, labels = new Map());
			for (const label of all(root, "label") as HTMLLabelElement[]) {
				const control = label.htmlFor ? nearestTo(label, this.withId(root, label.htmlFor))[0] : label.control;
				if (control) labels.set(control, [...labels.get(control) ?? [], label]);
			}
		}
		return labels.get(el) ?? [];
	}
	/** The words of its labels: of those nearest to it, or of all. */
	labelled(el: Element, all = false): string {
		const labels = all ? this.labelsOf(el) : nearestTo(el, this.labelsOf(el));
		return oneSpace(labels.map((label) => isWithheld(label, this.skip) ? "" : wordsIn(label, this.skip)).join(" "));
	}
	/** The name somebody gave it, and not its own words: a part of the page's, or a button's. */
	given(el: Element): string {
		const ids = attr(el, "aria-labelledby")?.split(/\s+/u).filter(Boolean) ?? [];
		const named = ids.map((id) => {
			const [by] = nearestTo(el, this.withId(rootOf(el), id));
			// Named by its own words when it has them, hidden or not: that is what the attribute is for.
			return by && !isWithheld(by, this.skip) ? attr(by, "aria-label") ?? wordsIn(by, this.skip) : "";
		});
		return oneSpace(named.join(" ")) || oneSpace(attr(el, "aria-label") ?? "");
	}
}

/** How icon sets name their pictures, in the markup they leave: a class, an attribute, or the sprite it is taken from. */
const ICON_CLASS = /^(?:lucide|tabler-icon|feather|bi|fa|mdi|ti|ri|ph|icon|octicon|heroicon|iconoir|glyphicon|uil|la|pi|cil)-([a-z][a-z0-9-]*)$/u;
const ICON_STYLE = /^(?:solid|regular|light|thin|duotone|brands|sharp|lg|sm|xs|xl|2xs|2xl|\d+x|fw|spin|pulse|beat|fade|bounce|flip.*|rotate.*|stack.*|border|inverse|icon|line|fill|bold)$/u;

function iconName(root: Element): string {
	for (const el of [root, ...all(root, "svg, i, span, use, [data-icon], [data-lucide]")]) {
		const said = attr(el, "data-lucide") ?? attr(el, "data-icon")
			// `DeleteIcon`: how one common library marks its own.
			?? /^([A-Z]\w+)Icon$/u.exec(attr(el, "data-testid") ?? "")?.[1]
			?? (tagOf(el) === "use" ? (attr(el, "href") ?? attr(el, "xlink:href"))?.split("#")[1]?.replace(/^(?:icon|ic|i)[-_]/u, "") : undefined)
			?? Array.from(el.classList).map((name) => ICON_CLASS.exec(name)?.[1]).find((name) => name && !ICON_STYLE.test(name));
		if (said && /^[A-Za-z][\w-]{0,40}$/u.test(said)) return said.replace(/([a-z])([A-Z])/gu, "$1-$2").toLowerCase();
	}
	return "";
}

const BUTTON_WORDS: Record<string, string> = {submit: "Submit", reset: "Reset"};

export interface Name {
	/** Empty when nothing on the page says what it is. */
	text: string;
	/** Only its icon says what it is: nobody can be sure that it does that. */
	icon: boolean;
	/** All that anything on the page says of it, its name or not. What it may do is judged by this. */
	said: string;
}

/** What a button says itself, whatever else it is called. */
function ownWords(el: Element, skip: (el: Element) => boolean): string {
	if (!isTag(el, "input")) return wordsIn(el, skip);
	if (el.type === "image") return el.alt;
	return ["button", "submit", "reset"].includes(el.type) ? el.value || BUTTON_WORDS[el.type] || "" : "";
}

/** `before` is the text right in front of a field: what a label that isn't tied to it says. */
export function nameOf(el: Element, role: PageElementRole, namer: Namer, skip: (el: Element) => boolean, before = ""): Name {
	const given = namer.given(el);
	const title = oneSpace(attr(el, "title") ?? "");
	const labels = namer.labelled(el, true);
	if (isFieldRole(role)) {
		// A box or a switch made of other elements is named by what is in it, a text field never: that is its value.
		const own = role === "textbox" || role === "spinbutton" || role === "combobox" || isTag(el, "input") ? "" : wordsIn(el, skip);
		const hint = oneSpace(attr(el, "placeholder") ?? attr(el, "aria-placeholder") ?? "");
		const text = given || namer.labelled(el) || own || title || hint || oneSpace(before);
		return {text: hideSecrets(text), icon: false, said: [given, labels, own, title, hint].join(" ")};
	}
	const own = oneSpace(ownWords(el, skip));
	const icon = iconName(el);
	const said = [given, own, title, labels, icon].join(" ");
	// People see its own words, and a card must say what they see. A sign alone ("×", "x") says nothing.
	const seen = plainWords(own);
	const text = given && seen.length > 1 && !` ${plainWords(given)} `.includes(` ${seen} `) ? `${own} (${given})` : given || own || title;
	return text ? {text: hideSecrets(text), icon: false, said} : {text: icon, icon: icon !== "", said};
}
