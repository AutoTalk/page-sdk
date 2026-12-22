/** Reading and driving the page's elements. Every selector here is a constant: none is built from a request. */
import {keepsValue} from "./keptValue.js";
import {PAGE_TOOL_LIMITS, type PageElementOption, type PageElementRole} from "./protocol.js";

const REDACT_SELECTOR = "[data-agent-redact]";
const DIALOG_SELECTOR = "dialog[open], [role=\"dialog\"], [role=\"alertdialog\"], [aria-modal=\"true\"]";
/** What a page takes away from assistive technology, or from everyone, while something else is in front. */
const CUT_OFF_SELECTOR = "[inert], [aria-hidden=\"true\"]";
/** What opens over a dialog, often outside it: a list, a menu, a dialog of its own. */
const POPUP_SELECTOR = "dialog[open], [role=\"dialog\"], [role=\"alertdialog\"], [role=\"listbox\"], [role=\"menu\"], [role=\"tree\"], [role=\"tooltip\"], [data-radix-popper-content-wrapper]";
/** Announcements stay readable beside a modal: the libraries that hide the page around one leave them out. */
const LIVE_SELECTOR = "[aria-live], [role=\"alert\"], [role=\"status\"], [role=\"log\"]";
const CONTROL_SELECTOR = "input, select, textarea";
/** Input types whose value is plain text a visitor could type. */
const TEXT_INPUT_TYPES = new Set([
	"text", "search", "email", "url", "tel", "number", "range", "color", "date", "month", "week", "time", "datetime-local",
]);
const FIELD_ROLES = new Set<PageElementRole>(["textbox", "spinbutton", "combobox", "checkbox", "radio", "switch"]);

/** Realm-safe: a page can host elements of another document's constructors. */
function isTag<K extends keyof HTMLElementTagNameMap>(el: Element, name: K): el is HTMLElementTagNameMap[K] {
	return el.localName === name;
}

// ── Secrets ─────────────────────────────────────────────────────────────────────────────────────────────

/** A password field stays one after a "show password" button turned it into a text field. */
const knownSecrets = new WeakSet<Element>();

function isSecretControl(el: Element): boolean {
	if (knownSecrets.has(el)) return true;
	const type = (el.getAttribute("type") ?? "").trim().toLowerCase();
	const tokens = (el.getAttribute("autocomplete") ?? "").toLowerCase().split(/\s+/u);
	const secret = (isTag(el, "input") && (type === "password" || type === "file"))
		|| tokens.some((token) => token === "current-password" || token === "new-password" || token === "one-time-code" || token.startsWith("cc-"));
	if (secret) knownSecrets.add(el);
	return secret;
}

/**
 * Whether `el` holds a password, a file, a one-time code or card data. A wrapper declared as a field, and a label, are
 * as secret as the control they stand for.
 */
export function isSecretElement(el: Element, role?: PageElementRole): boolean {
	if (isSecretControl(el)) return true;
	if (isTag(el, "label") && el.control && isSecretControl(el.control)) return true;
	return role !== undefined && FIELD_ROLES.has(role) && Array.from(el.querySelectorAll(CONTROL_SELECTOR)).some(isSecretControl);
}

/** What a picture of `root` must leave out, besides what the host redacted. */
export function secretControls(root: ParentNode): Element[] {
	return Array.from(root.querySelectorAll(CONTROL_SELECTOR)).filter(isSecretControl);
}

export function attributeRedacted(root: ParentNode): Element[] {
	return Array.from(root.querySelectorAll(REDACT_SELECTOR));
}

export function isWithin(el: Node, containers: Iterable<Element>): boolean {
	for (const container of containers) if (container.contains(el)) return true;
	return false;
}

export function isAttributeRedacted(el: Element): boolean {
	return el.closest(REDACT_SELECTOR) !== null;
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
	for (let node: Element | null = el; node; node = (node.getRootNode() as Partial<ShadowRoot>).host ?? null) {
		if (node.closest(CUT_OFF_SELECTOR)) return true;
	}
	return false;
}

function isRendered(el: Element): boolean {
	if (!el.isConnected) return false;
	if (typeof el.checkVisibility === "function") return el.checkVisibility({visibilityProperty: true, contentVisibilityAuto: false});
	const view = el.ownerDocument.defaultView;
	if (!view) return false;
	if (view.getComputedStyle(el).visibility === "hidden") return false;
	for (let node: Element | null = el; node; node = node.parentElement) {
		if (view.getComputedStyle(node).display === "none") return false;
	}
	return true;
}

export interface Modal {
	el: Element;
	/** It is one because the page around it is hidden, not because it says so. */
	byHiding: boolean;
}

/**
 * The topmost open modal, leaving out one that holds the chat itself (a full-screen chat on a phone). `ownUi` is the
 * chat, its panel and the control bar: whether they are hidden or shown says nothing about the page.
 */
export function openModal(doc: Document, chatFrame: Element | null, ownUi: readonly Element[]): Modal | null {
	const modals = Array.from(doc.querySelectorAll(DIALOG_SELECTOR)).flatMap((el): Modal[] => {
		if (chatFrame && el.contains(chatFrame)) return [];
		// The browser itself locks the rest of the page, whatever the attributes around it say.
		if (isTag(el, "dialog") && matches(el, ":modal")) return isRendered(el) ? [{el, byHiding: false}] : [];
		if (!isShown(el)) return [];
		if (el.getAttribute("aria-modal") === "true") return [{el, byHiding: false}];
		return isPageHiddenAround(el, ownUi) ? [{el, byHiding: true}] : [];
	});
	return modals.at(-1) ?? null;
}

/**
 * Whether `modal` leaves `el` usable. A list or dialog opened from a modal is often drawn outside it. Where the modal
 * hides the page around it, one that is not hidden was opened over it, and counts as part of it.
 */
export function isInFront(el: Element, modal: Modal | null): boolean {
	return !modal || modal.el.contains(el) || (modal.byHiding && el.closest(POPUP_SELECTOR) !== null);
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
		for (const node of Array.from(parent.childNodes)) {
			if (node.nodeType === 3 && node.nodeValue?.trim()) return true;
			if (node.nodeType !== 1) continue;
			const el = node as Element;
			if (el === dialog || ownUi.includes(el) || NOT_CONTENT.has(el.localName) || el.matches(`${POPUP_SELECTOR}, ${LIVE_SELECTOR}`) || !isRendered(el)) continue;
			if (el.matches(CUT_OFF_SELECTOR)) hidden ||= Boolean(el.textContent?.trim()) || el.matches(CONTENT_SELECTOR) || el.querySelector(CONTENT_SELECTOR) !== null;
			else if (el.matches(CONTENT_SELECTOR) || leavesContent(el)) return true;
		}
		return false;
	};
	return !leavesContent(dialog.ownerDocument.body) && hidden;
}

function matches(el: Element, selector: string): boolean {
	try {
		return el.matches(selector);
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
	const declared = el.getAttribute("role");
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
		|| el.closest("[aria-disabled=\"true\"]") !== null
		|| ((isTag(el, "input") || isTag(el, "textarea")) && el.readOnly && isTextControl(el));
}

export function readState(el: Element): ElementState {
	const state: ElementState = {disabled: isDisabled(el)};
	if (el.getAttribute("aria-invalid") === "true" || matches(el, ":user-invalid")) state.invalid = true;
	if (el.getAttribute("aria-required") === "true") state.required = true;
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
		state.options = Array.from(el.options)
			.filter((option) => !matches(option, ":disabled"))
			.map((option) => ({value: option.value, label: option.label || option.text}));
	} else if (el.hasAttribute("aria-checked")) {
		state.checked = el.getAttribute("aria-checked") === "true";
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
		const probe = el.ownerDocument.createElement("input");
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
	const EventOf = el.ownerDocument.defaultView?.Event ?? Event;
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

export function setChecked(el: Element, value: string | undefined): ActOutcome {
	const wanted = value ?? "true";
	if (wanted !== "true" && wanted !== "false") return badValue("Use true or false.");
	const {checked} = readState(el);
	if (checked === undefined) return notHere("be checked");
	if (checked === (wanted === "true")) return null;
	if (isTag(el, "input") && el.type === "radio" && wanted === "false") return badValue("Choose another option instead.");
	(el as HTMLElement).click();
	return null;
}

export function clearControl(el: Element): ActOutcome {
	return isTextControl(el) ? fillControl(el, "") : notHere("be cleared");
}

/** A link that leaves the app, downloads, or opens another window is the visitor's to click. */
export function clickElement(el: Element): ActOutcome {
	const link = el.closest("a[href], area[href]") as HTMLAnchorElement | null;
	if (link) {
		const target = link.target.toLowerCase();
		if (link.hasAttribute("download") || (target !== "" && target !== "_self") || link.origin !== el.ownerDocument.location.origin) {
			return {error: "op_not_allowed", reason: "This link leaves the page: the visitor has to click it."};
		}
	}
	if (typeof (el as HTMLElement).click !== "function") return notHere("be clicked");
	(el as HTMLElement).click();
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
	el.scrollIntoView({block: "center", inline: "nearest", behavior: prefersReducedMotion(el.ownerDocument.defaultView) ? "auto" : "smooth"});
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
		if (node.nodeType === 3) {
			line += node.nodeValue ?? "";
			return;
		}
		if (node.nodeType !== 1) return;
		const el = node as Element;
		const tag = el.localName;
		if (OUTLINE_SKIPPED.has(tag) || isTag(el, "input") || matches(el, "[contenteditable]:not([contenteditable=\"false\"])")) return;
		if (skip(el) || !isShown(el)) return;
		const heading = /^h([1-6])$/u.exec(tag);
		const block = heading !== null || OUTLINE_BLOCKS.has(tag);
		if (block) flush();
		if (heading) line = `${"#".repeat(Number(heading[1]))} `;
		else if (tag === "li") line = "- ";
		else if (tag === "td" || tag === "th") line += line.trim() ? " | " : "";
		el.childNodes.forEach(walk);
		if (block) flush();
	};
	if (!skip(root)) walk(root);
	flush();
	// Lines are joined by a separator, not a line break: the protocol turns those into spaces.
	return lines.join(" / ").slice(0, PAGE_TOOL_LIMITS.regionText);
}
