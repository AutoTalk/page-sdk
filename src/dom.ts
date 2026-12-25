/** Reading and driving the page's elements. Every selector here is a constant: none is built from a request. */
import {sha256} from "./address.js";
import {keepsValue} from "./keptValue.js";
import {all, attr, bodyOf, boxOf, byId, contains, docOf, first, has, hasRoom, hostOf, is, isBefore, isInPage, nearest, nodesIn, parentOf, scrollerOf, shadowOf, styleOf, tagOf, textOf, typeOf, upFrom, viewOf, windowOf} from "./nodes.js";
import {press} from "./press.js";
import {PAGE_TOOL_LIMITS, type PageElementOption, type PageElementRole} from "./protocol.js";

const REDACT_SELECTOR = "[data-agent-redact]";
const DIALOG_SELECTOR = "dialog[open], [role=\"dialog\"], [role=\"alertdialog\"], [aria-modal=\"true\"]";
/** What a page takes away from assistive technology, or from everyone, while something else is in front. */
const CUT_OFF_SELECTOR = "[inert], [aria-hidden=\"true\"]";
/** What opens over a dialog, often outside it: a list, a menu, a dialog of its own. */
const POPUP_SELECTOR = "dialog[open], [role=\"dialog\"], [role=\"alertdialog\"], [role=\"listbox\"], [role=\"menu\"], [role=\"tree\"], [role=\"tooltip\"], [data-radix-popper-content-wrapper]";
/** Of these, what is only ever opened from something, and closed by the next press. */
const LIST_SELECTOR = "[role=\"listbox\"], [role=\"menu\"], [role=\"tree\"], [data-radix-popper-content-wrapper]";
/** Announcements stay readable beside a modal: the libraries that hide the page around one leave them out. */
const LIVE_SELECTOR = "[aria-live], [role=\"alert\"], [role=\"status\"], [role=\"log\"]";
const CONTROL_SELECTOR = "input, select, textarea";
const ROW_SELECTOR = "tr, li, article, [role=\"row\"], [role=\"listitem\"]";
/** Input types whose value is plain text a visitor could type. */
const TEXT_INPUT_TYPES = new Set([
	"text", "search", "email", "url", "tel", "number", "range", "color", "date", "month", "week", "time", "datetime-local",
]);
const FIELD_ROLES = new Set<PageElementRole>(["textbox", "spinbutton", "combobox", "checkbox", "radio", "switch"]);

/** Realm-safe: a page can host elements of another document's constructors. */
export function isTag<K extends keyof HTMLElementTagNameMap>(el: Element, name: K): el is HTMLElementTagNameMap[K] {
	return tagOf(el) === name;
}

// ── Secrets ─────────────────────────────────────────────────────────────────────────────────────────────

/** A password field stays one after a "show password" button turned it into a text field. */
const knownSecrets = new WeakSet<Element>();
/** What password fields were called: some buttons put a text field in the place of one. */
const secretNames = new Set<string>();
function namesOf(el: Element): string[] {
	const named = ["name", "id", "aria-label", "placeholder"].map((name) => [name, attr(el, name)] as const);
	const labels = isTag(el, "input") || isTag(el, "textarea") ? [...el.labels ?? []].map((label) => ["label", textOf(label)] as const) : [];
	return [...named, ...labels].flatMap(([name, text]) => text?.trim() ? [`${name}=${text.trim()}`] : []);
}
/** What password fields held when they went, as hashes: "Show password" can put another field in its place that has no name at all. */
const secretValues = new Set<string>();
/** Shorter ones are likely to stand somewhere else too. */
const SHORT_PASSWORD = 4;
const printOf = (value: string) => String(sha256(`password ${value}`));
function rememberValue(el: Element): void {
	if (isTag(el, "input") && el.value.length >= SHORT_PASSWORD) secretValues.add(printOf(el.value));
}
function rememberPassword(el: Element): void {
	knownSecrets.add(el);
	for (const name of namesOf(el)) secretNames.add(name);
}

function isSecretControl(el: Element): boolean {
	if (knownSecrets.has(el)) return true;
	if (secretValues.size && (isTag(el, "textarea") || isTag(el, "input")) && el.value.length >= SHORT_PASSWORD && secretValues.has(printOf(el.value))) {
		knownSecrets.add(el);
		return true;
	}
	if (secretNames.size && (isTag(el, "textarea") || (isTag(el, "input") && TEXT_INPUT_TYPES.has(el.type))) && namesOf(el).some((name) => secretNames.has(name))) return true;
	const type = (attr(el, "type") ?? "").trim().toLowerCase();
	const tokens = (attr(el, "autocomplete") ?? "").toLowerCase().split(/\s+/u);
	const secret = (isTag(el, "input") && (type === "password" || type === "file"))
		|| tokens.some((token) => token === "current-password" || token === "new-password" || token === "one-time-code" || token.startsWith("cc-"));
	if (type === "password" && secret) rememberPassword(el);
	else if (secret) knownSecrets.add(el);
	return secret;
}

/**
 * Whether `el` holds a password, a file, a one-time code or card data. A wrapper declared as a field, and a label, are
 * as secret as the control they stand for.
 */
export function isSecretElement(el: Element, role?: PageElementRole): boolean {
	if (isSecretControl(el)) return true;
	if (isTag(el, "label") && el.control && isSecretControl(el.control)) return true;
	return role !== undefined && FIELD_ROLES.has(role) && all(el, CONTROL_SELECTOR).some(isSecretControl);
}

/** What a picture of `root` must leave out, besides what the host redacted. */
export function secretControls(root: ParentNode): Element[] {
	return all(root, CONTROL_SELECTOR).filter(isSecretControl);
}

export function attributeRedacted(root: ParentNode): Element[] {
	return all(root, REDACT_SELECTOR);
}

export function isWithin(el: Node, containers: Iterable<Element>): boolean {
	for (const container of containers) if (contains(container, el)) return true;
	return false;
}

export function isAttributeRedacted(el: Element): boolean {
	return nearest(el, REDACT_SELECTOR) !== null;
}

// ── What is shown ───────────────────────────────────────────────────────────────────────────────────────

/**
 * Rendered and usable: not `display: none`, `visibility: hidden` or `hidden`, and not inside an `inert` or
 * `aria-hidden="true"` part. Scrolled away still counts as shown.
 */
export function isShown(el: Element): boolean {
	return isRendered(el) && !isCutOff(el);
}

/** Looks up from `el` only: a decorative icon hidden inside a button leaves the button usable. */
function isCutOff(el: Element): boolean {
	for (let node: Element | null = el; node; node = hostOf(node)) {
		if (nearest(node, CUT_OFF_SELECTOR)) return true;
	}
	return false;
}

function isRendered(el: Element): boolean {
	if (!isInPage(el)) return false;
	const view = viewOf(el);
	if (typeof el.checkVisibility === "function") {
		if (el.checkVisibility({visibilityProperty: true, contentVisibilityAuto: false})) return true;
		// `display: contents` has no box of its own, yet what is inside it is shown.
		if (view?.getComputedStyle(el).display !== "contents") return false;
		const parent = parentOf(el) ?? hostOf(el);
		return parent ? isRendered(parent) : true;
	}
	if (!view) return false;
	if (view.getComputedStyle(el).visibility === "hidden") return false;
	for (let node: Element | null = el; node; node = parentOf(node)) {
		if (view.getComputedStyle(node).display === "none") return false;
	}
	return true;
}

function isLaidOver(el: Element): boolean {
	const view = viewOf(el);
	// What only stands out of the box it is in lies over that alone.
	const isPlaced = (node: Element) => {
		const position = view?.getComputedStyle(node).position ?? "";
		return position === "fixed" || (position === "absolute" && [null, bodyOf(docOf(el)) as Element].includes((node as HTMLElement).offsetParent));
	};
	for (let node: Element | null = el; node && node !== bodyOf(docOf(el)); node = parentOf(node)) if (isPlaced(node)) return true;
	return all(el, ":scope > *, :scope > * > *").some(isPlaced);
}

export interface Modal {
	el: Element;
	/** What makes it one: the browser locks the rest of the page, the page around it is hidden, or it only says so. */
	by: "browser" | "hiding" | "word";
}

/**
 * The topmost open modal, leaving out one that holds the chat itself (a full-screen chat on a phone). `ownUi` is the
 * chat, its panel and the control bar: whether they are hidden or shown says nothing about the page. With `laidOver` one that
 * only says that it is a modal, and stands in the page's text, is none: a comment can say so.
 */
export function openModal(doc: Document, chatFrame: Element | null, ownUi: readonly Element[], laidOver = false): Modal | null {
	const modals = all(doc, DIALOG_SELECTOR).flatMap((el): Modal[] => {
		if (chatFrame && contains(el, chatFrame)) return [];
		// The browser itself locks the rest of the page, whatever the attributes around it say.
		if (isTag(el, "dialog") && matches(el, ":modal")) return isRendered(el) ? [{el, by: "browser"}] : [];
		if (!isShown(el)) return [];
		if (attr(el, "aria-modal") === "true") return !laidOver || isLaidOver(el) ? [{el, by: "word"}] : [];
		return isPageHiddenAround(el, ownUi) ? [{el, by: "hiding"}] : [];
	});
	return modals.at(-1) ?? null;
}

/**
 * Whether `modal` leaves `el` usable. A list or dialog opened from a modal is often drawn outside it. Where the modal
 * hides the page around it, one that is not hidden was opened over it, and counts as part of it. Where it only says that it is one, so
 * does a list or a menu drawn after it.
 */
export function isInFront(el: Element, modal: Modal | null): boolean {
	if (!modal || contains(modal.el, el)) return true;
	const popup = nearest(el, modal.by === "word" ? LIST_SELECTOR : POPUP_SELECTOR);
	return popup !== null && (modal.by === "hiding" || (modal.by === "word" && isBefore(modal.el, popup)));
}

/** {@link isShown} for one whose parents are known to be shown: a walk from the top asks nothing twice. */
export function isShownHere(el: Element): boolean {
	return !is(el, CUT_OFF_SELECTOR) && isRendered(el);
}

/** What a node holds as the browser puts it together: an open shadow root instead of its host's own children, and what a slot was given. */
export function childrenOf(node: Node): Node[] {
	if (typeOf(node) === 1) {
		const el = node as Element;
		if (isTag(el, "slot")) {
			const given = el.assignedNodes({flatten: true});
			if (given.length) return given;
		}
		const shadow = shadowOf(el);
		if (shadow) return nodesIn(shadow);
	}
	return nodesIn(node);
}

/** The same without what is folded: of a closed `<details>` only its summary is drawn. */
export function drawnChildrenOf(node: Node): Node[] {
	const children = childrenOf(node);
	if (typeOf(node) !== 1 || tagOf(node as Element) !== "details" || has(node as Element, "open")) return children;
	const summary = children.find((child) => typeOf(child) === 1 && tagOf(child as Element) === "summary");
	return summary ? [summary] : [];
}

/** What was opened over a modal and is drawn outside it, outermost only. */
export function popupsInFront(doc: Document, modal: Modal): Element[] {
	const open = all(doc, POPUP_SELECTOR).filter((el) => !contains(modal.el, el) && !contains(el, modal.el) && isInFront(el, modal) && isShown(el));
	return open.filter((el) => !open.some((other) => other !== el && contains(other, el)));
}

/**
 * Drawn, and yet nobody can see it: a drawer pushed off the screen, a part folded to nothing. Looks at `el` alone, for a walk
 * from the top. Text that only a screen reader reads is a pixel wide: that is still said.
 */
export function isOutOfSight(el: Element, style: CSSStyleDeclaration): boolean {
	if (style.contentVisibility === "hidden") return true;
	if (style.overflow !== "visible" && style.overflow !== "" && nodesIn(el).length > 0 && !hasRoom(el) && style.display !== "inline" && style.display !== "contents") return true;
	const fixed = style.position === "fixed";
	if (!fixed && style.position !== "absolute" && (style.transform === "none" || style.transform === "")) return false;
	const doc = docOf(el);
	const view = windowOf(doc);
	const page = scrollerOf(doc);
	if (!view || !page) return false;
	// What is fixed never scrolls into view. For the rest there is nothing before the page's beginning, nor beside its end. A page that is read from
	// the right begins there, and goes on to the left.
	const wide = Math.max(page.scrollWidth, view.innerWidth);
	const [first, last] = styleOf(page)?.direction === "rtl" ? [view.innerWidth - wide, view.innerWidth] : [0, wide];
	const isAway = ({left, right, top, bottom, width, height}: DOMRect) => (width > 0 || height > 0) && (fixed
		? right <= 0 || left >= view.innerWidth || bottom <= 0 || top >= view.innerHeight
		: right + view.scrollX <= first || bottom + view.scrollY <= 0 || left + view.scrollX >= last);
	if (!isAway(boxOf(el)) || (!fixed && isScrolledAway(el))) return false;
	// The strip of a carousel is pushed aside for the picture that stands out of it to be seen.
	const inside = doc.createRange();
	inside.selectNodeContents(el);
	return !nodesIn(el).length || isAway(inside.getBoundingClientRect());
}

/** Rows of a list that scrolls by itself stand above the page's beginning once it is scrolled: they come back with it. */
function isScrolledAway(el: Element): boolean {
	const {right, bottom} = boxOf(el);
	for (const box of upFrom(el)) {
		if (box === el || !(box.scrollTop > 0 || box.scrollLeft !== 0)) continue;
		const {left, top} = boxOf(box);
		return bottom + box.scrollTop > top && right + Math.abs(box.scrollLeft) > left;
	}
	return false;
}

const PASSWORDS = "input[type=\"password\" i]";
function passwordsIn(el: Element): Element[] {
	return is(el, PASSWORDS) ? [el] : nodesIn(el).length ? all(el, PASSWORDS) : [];
}
/**
 * Remembers every password field from now on: what is typed in it stays secret, also when it is read for the first time only once a
 * "show password" button changed its type, or put another field in its place. One in a web component is known once somebody types in it.
 */
export function watchPasswords(doc: Document): () => void {
	const observer = new MutationObserver((records) => {
		for (const {target, oldValue, addedNodes, removedNodes} of records) {
			if (oldValue?.trim().toLowerCase() === "password") rememberPassword(target as Element);
			// One can be there for a moment only, filled in by the page and put away before anybody looks.
			for (const node of addedNodes) if (typeOf(node) === 1) passwordsIn(node as Element).forEach(rememberPassword);
			for (const node of removedNodes) if (typeOf(node) === 1) passwordsIn(node as Element).forEach(rememberValue);
		}
	});
	observer.observe(doc, {subtree: true, childList: true, attributes: true, attributeFilter: ["type"], attributeOldValue: true});
	all(doc, PASSWORDS).forEach(rememberPassword);
	const onType = (event: Event) => {
		const [target] = event.composedPath();
		if (target instanceof Element && isTag(target, "input") && target.type === "password") rememberPassword(target);
	};
	doc.addEventListener("input", onType, true);
	return () => {
		observer.disconnect();
		doc.removeEventListener("input", onType, true);
	};
}

const NOT_CONTENT = new Set(["script", "style", "template", "noscript", "link", "meta"]);
const CONTENT_SELECTOR = "button, input, select, textarea";

/**
 * Whether the page around a dialog is hidden: something with words or controls is, and nothing with them is left. So a
 * decorative icon, or a closed drawer, beside a dialog that is not modal does not make it one.
 */
function isPageHiddenAround(dialog: Element, ownUi: readonly Element[]): boolean {
	let hidden = false;
	const leavesContent = (parent: Element): boolean => {
		for (const node of nodesIn(parent)) {
			if (typeOf(node) === 3 && node.nodeValue?.trim()) return true;
			if (typeOf(node) !== 1) continue;
			const el = node as Element;
			if (el === dialog || ownUi.includes(el) || NOT_CONTENT.has(tagOf(el)) || is(el, `${POPUP_SELECTOR}, ${LIVE_SELECTOR}`) || !isRendered(el)) continue;
			if (is(el, CUT_OFF_SELECTOR)) hidden ||= textOf(el).trim() !== "" || is(el, CONTENT_SELECTOR) || first(el, CONTENT_SELECTOR) !== null;
			else if (is(el, CONTENT_SELECTOR) || leavesContent(el)) return true;
		}
		return false;
	};
	return !leavesContent(bodyOf(docOf(dialog))) && hidden;
}

function matches(el: Element, selector: string): boolean {
	try {
		return is(el, selector);
	} catch {
		return false;
	}
}

// ── State of an element ─────────────────────────────────────────────────────────────────────────────────

export interface ElementState {
	value?: string;
	checked?: boolean;
	required?: boolean;
	disabled?: boolean;
	invalid?: boolean;
	options?: PageElementOption[];
	min?: number;
	max?: number;
}

export function inferRole(el: Element): PageElementRole {
	const declared = attr(el, "role");
	switch (declared) {
		case "textbox": case "spinbutton": case "combobox": case "checkbox": case "radio": case "switch":
		case "button": case "link": case "tab": case "menuitem": case "group":
			return declared;
		case "searchbox": return "textbox";
	}
	if (isTag(el, "select")) return "combobox";
	if (isTag(el, "textarea")) return "textbox";
	if (isTag(el, "button") || isTag(el, "summary")) return "button";
	if (isTag(el, "a")) return "link";
	if (isTag(el, "input")) {
		if (el.type === "checkbox" || el.type === "radio") return el.type;
		if (el.type === "number" || el.type === "range") return "spinbutton";
		if (["button", "submit", "reset", "image"].includes(el.type)) return "button";
		return "textbox";
	}
	return "group";
}

export function isFieldRole(role: PageElementRole): boolean {
	return FIELD_ROLES.has(role);
}

/** Whether an entry of an open list was opened from a table's row or a list's entry, wherever the page draws it. */
export function isOpenedFromRow(el: Element): boolean {
	const list = nearest(el, "[role=\"listbox\"], [role=\"menu\"]");
	const around = list && parentOf(list);
	if (around && nearest(around, ROW_SELECTOR)) return true;
	const id = list?.id;
	return Boolean(id) && all(docOf(el), "[aria-controls], [aria-owns]")
		.some((opener) => [attr(opener, "aria-controls"), attr(opener, "aria-owns")].some((ids) => ids?.split(/\s+/u).includes(id!)) && nearest(opener, ROW_SELECTOR) !== null);
}

/**
 * A link that opens a page, or a place on this one that is there to see. Any other stands for a button, `#`, `#!` or `#delete-dialog`:
 * only a script knows what it does, and it does something else in each row.
 */
export function isRealLink(el: Element): boolean {
	const href = attr(el, "href")?.trim() ?? "";
	if (!isTag(el, "a") || !href || el.protocol === "javascript:") return false;
	const {pathname, search} = docOf(el).location;
	if (!href.includes("#") || el.pathname !== pathname || el.search !== search || /^#!?\//u.test(el.hash)) return true;
	const place = el.hash.slice(1);
	const there = place ? byId(docOf(el), place) : null;
	return place === "top" || (there !== null && isShown(there));
}

/** A button that submits its form: it saves or sends something. */
export function isSubmitLike(el: Element): boolean {
	if (isTag(el, "button")) return el.type === "submit" && el.form !== null;
	return isTag(el, "input") && (el.type === "submit" || el.type === "image");
}

function numberOf(value: string): number | undefined {
	const number = value.trim() === "" ? Number.NaN : Number(value);
	return Number.isFinite(number) ? number : undefined;
}

export function isDisabled(el: Element): boolean {
	return matches(el, ":disabled")
		|| nearest(el, "[aria-disabled=\"true\"]") !== null
		|| ((isTag(el, "input") || isTag(el, "textarea")) && el.readOnly && isTextControl(el));
}

/** Of a list to choose from, `keep` says which choices count, and at most `most` of them are read, with the one that is chosen. */
export function readState(el: Element, keep: (option: Element) => boolean = () => true, most = Infinity): ElementState {
	const state: ElementState = {disabled: isDisabled(el)};
	if (attr(el, "aria-invalid") === "true" || matches(el, ":user-invalid")) state.invalid = true;
	if (attr(el, "aria-required") === "true") state.required = true;
	if (isTag(el, "input")) {
		if (el.required) state.required = true;
		if (el.type === "checkbox" || el.type === "radio") state.checked = el.checked;
		else if (isTextControl(el)) state.value = el.value;
		const min = numberOf(el.min);
		const max = numberOf(el.max);
		if (min !== undefined) state.min = min;
		if (max !== undefined) state.max = max;
	} else if (isTag(el, "textarea")) {
		if (el.required) state.required = true;
		state.value = el.value;
	} else if (isTag(el, "select")) {
		if (el.required) state.required = true;
		state.value = el.value;
		const options: HTMLOptionElement[] = [];
		for (let i = 0; i < el.options.length && options.length < most; i += 1) {
			const option = el.options[i]!;
			if (!matches(option, ":disabled") && keep(option)) options.push(option);
		}
		const [chosen] = Array.from(el.selectedOptions);
		if (chosen && options.length === most && !options.includes(chosen) && !matches(chosen, ":disabled") && keep(chosen)) options[most - 1] = chosen;
		state.options = options.map((option) => ({value: option.value, label: option.label || option.text}));
	} else if (has(el, "aria-checked")) {
		state.checked = attr(el, "aria-checked") === "true";
	}
	return state;
}

/** Types whose value the browser rewrites into its own form of the same date or time. */
const DATE_INPUT_TYPES = new Set(["date", "month", "week", "time", "datetime-local"]);

/**
 * Whether a field that was filled with `asked` still holds it, reformatted at most; see {@link keepsValue}. True for
 * anything but a native field: only the host's code knows the value of its own widget.
 */
export function holdsValue(el: Element, asked: string): boolean {
	if (isTag(el, "select")) return el.value === asked;
	if (!isTextControl(el)) return true;
	if (isTag(el, "input") && DATE_INPUT_TYPES.has(el.type)) {
		const probe = docOf(el).createElement("input");
		probe.type = el.type;
		probe.value = asked;
		return el.value === probe.value;
	}
	return keepsValue(asked, el.value);
}

// ── Default handlers ────────────────────────────────────────────────────────────────────────────────────

export type Refusal = "op_not_allowed" | "value_rejected";
/** Null when it was done. */
export type ActOutcome = {error: Refusal; reason: string} | null;
/** `keepFocus`: the person is writing in the chat, and a press must not take the keyboard from there. */
export interface Hands {
	keepFocus: boolean;
}
const FREE: Hands = {keepFocus: false};

const notHere = (what: string): ActOutcome => ({error: "op_not_allowed", reason: `This element needs its own handler to ${what}.`});
const badValue = (reason: string): ActOutcome => ({error: "value_rejected", reason});

export function isTextControl(el: Element): el is HTMLInputElement | HTMLTextAreaElement {
	return isTag(el, "textarea") || (isTag(el, "input") && TEXT_INPUT_TYPES.has(el.type));
}

/**
 * React and its like replace the `value` property on the element itself to follow it; writing through the prototype's
 * own setter, then sending `input`, is what makes them see a change.
 */
function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
	const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set;
	if (setter) setter.call(el, value);
	else el.value = value;
}

function announceChange(el: Element): void {
	const EventOf = viewOf(el)?.Event ?? Event;
	el.dispatchEvent(new EventOf("input", {bubbles: true, composed: true}));
	el.dispatchEvent(new EventOf("change", {bubbles: true}));
}

export function fillControl(el: Element, value: string): ActOutcome {
	if (isTag(el, "select")) return selectOption(el, value);
	if (!isTextControl(el)) return notHere("be filled");
	if (el.maxLength >= 0 && value.length > el.maxLength) return badValue(`At most ${el.maxLength} characters fit here.`);
	if (isTag(el, "input") && value !== "" && (el.type === "number" || el.type === "range")) {
		const number = numberOf(value);
		const min = numberOf(el.min);
		const max = numberOf(el.max);
		if (number === undefined) return badValue("This field takes a number.");
		if (min !== undefined && number < min) return badValue(`The smallest value is ${min}.`);
		if (max !== undefined && number > max) return badValue(`The largest value is ${max}.`);
	}
	const before = el.value;
	setNativeValue(el, value);
	// The browser empties a value its input type cannot hold (a date written in words).
	if (value !== "" && el.value === "") {
		setNativeValue(el, before);
		return badValue("This field does not take a value of that form.");
	}
	announceChange(el);
	return null;
}

export function selectOption(el: Element, value: string | undefined): ActOutcome {
	if (isTag(el, "input") && el.type === "radio") return setChecked(el, "true");
	if (!isTag(el, "select") || el.multiple) return notHere("choose an option");
	const option = Array.from(el.options).find((entry) => entry.value === value && !matches(entry, ":disabled"));
	if (!option) return badValue("That is not one of the options.");
	setNativeValue(el, option.value);
	announceChange(el);
	return null;
}

export function setChecked(el: Element, value: string | undefined, {keepFocus}: Hands = FREE): ActOutcome {
	const wanted = value ?? "true";
	if (wanted !== "true" && wanted !== "false") return badValue("Use true or false.");
	const {checked} = readState(el);
	if (checked === undefined) return notHere("be checked");
	if (checked === (wanted === "true")) return null;
	if (isTag(el, "input") && el.type === "radio" && wanted === "false") return badValue("Choose another option instead.");
	if (isTag(el, "input")) el.click();
	else press(el, keepFocus);
	return null;
}

export function clearControl(el: Element): ActOutcome {
	return isTextControl(el) ? fillControl(el, "") : notHere("be cleared");
}

/**
 * A field or a button of a form that goes to another site, or to another window: for the person alone, like a link there. A
 * comment on the page can hold a form with the names of the page's own fields.
 */
export function sendsElsewhere(el: Element): boolean {
	const {form} = el as Partial<HTMLInputElement>;
	if (!form) return false;
	const {location, baseURI} = docOf(el);
	const elsewhere = (address: string | null) => {
		if (!address?.trim()) return false;
		try {
			return new URL(address, baseURI).origin !== location.origin;
		} catch {
			return true;
		}
	};
	const window = (target: string | null) => target !== null && target.trim() !== "" && target.trim().toLowerCase() !== "_self";
	if (elsewhere(attr(form, "action"))) return true;
	return isSubmitLike(el) && (elsewhere(attr(el, "formaction")) || window(attr(el, "formtarget") ?? attr(form, "target")));
}

/** A link that leaves the app, downloads, or opens another window: only the visitor may click it. */
export function leavesPage(el: Element): boolean {
	const link = nearest(el, "a[href], area[href]") as HTMLAnchorElement | null;
	if (!link) return false;
	const target = link.target.toLowerCase();
	return has(link, "download") || (target !== "" && target !== "_self") || link.origin !== docOf(el).location.origin;
}

export function clickElement(el: Element, _value?: string, {keepFocus}: Hands = FREE): ActOutcome {
	if (leavesPage(el)) return {error: "op_not_allowed", reason: "This link leaves the page: the visitor has to click it."};
	if (typeof (el as HTMLElement).click !== "function") return notHere("be clicked");
	press(el, keepFocus);
	return null;
}

export function focusElement(el: Element): ActOutcome {
	(el as HTMLElement).focus();
	return null;
}

export function prefersReducedMotion(view: Window | null): boolean {
	return typeof view?.matchMedia === "function" && view.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function scrollToElement(el: Element): ActOutcome {
	el.scrollIntoView({block: "center", inline: "nearest", behavior: prefersReducedMotion(viewOf(el)) ? "auto" : "smooth"});
	return null;
}

// ── Outline of a region ─────────────────────────────────────────────────────────────────────────────────

const OUTLINE_SKIPPED = new Set(["script", "style", "template", "noscript", "iframe", "object", "embed", "canvas", "svg", "textarea", "select", "datalist", "option"]);
const OUTLINE_BLOCKS = new Set([
	"address", "article", "aside", "blockquote", "dd", "div", "dl", "dt", "fieldset", "figcaption", "figure", "footer", "form", "header",
	"legend", "li", "main", "nav", "ol", "p", "pre", "section", "table", "tbody", "tfoot", "thead", "tr", "ul", "br", "hr",
]);

/**
 * The text a visitor reads in `root`, one block a line. Field values are never read: controls are left out, and so is
 * anything hidden or that `skip` names (redacted parts, third parties' text).
 */
export function outlineOf(root: Element, skip: (el: Element) => boolean): string {
	const lines: string[] = [];
	let line = "";
	let length = 0;
	const flush = () => {
		const text = line.replace(/\s+/gu, " ").trim();
		if (text) {
			lines.push(text);
			length += text.length + 3;
		}
		line = "";
	};
	const walk = (node: Node): void => {
		if (length > PAGE_TOOL_LIMITS.regionText) return;
		if (typeOf(node) === 3) {
			line += node.nodeValue ?? "";
			return;
		}
		if (typeOf(node) !== 1) return;
		const el = node as Element;
		const tag = tagOf(el);
		if (OUTLINE_SKIPPED.has(tag) || isTag(el, "input") || matches(el, "[contenteditable]:not([contenteditable=\"false\"])")) return;
		if (skip(el) || !isShown(el)) return;
		const heading = /^h([1-6])$/u.exec(tag);
		const block = heading !== null || OUTLINE_BLOCKS.has(tag);
		if (block) flush();
		if (heading) line = `${"#".repeat(Number(heading[1]))} `;
		else if (tag === "li") line = "- ";
		else if (tag === "td" || tag === "th") line += line.trim() ? " | " : "";
		(shadowOf(el) ? nodesIn(el) : drawnChildrenOf(el)).forEach(walk);
		if (block) flush();
	};
	if (!skip(root)) walk(root);
	flush();
	// Lines are joined by a separator, not a line break: the protocol turns those into spaces.
	return lines.join(" / ").slice(0, PAGE_TOOL_LIMITS.regionText);
}
