/**
 * The page's elements, asked through the browser's own prototypes. A form answers `form.children` with its field of that name, and
 * a document `document.body` with a picture somebody called so: without this, any HTML on the page could answer in an element's
 * place, or send a climb round in circles.
 */
const ask = <T>(proto: object, name: string, node: object): T => Reflect.get(proto, name, node) as T;

/** 1 for an element, 3 for text. */
export const typeOf = (node: Node): number => ask(Node.prototype, "nodeType", node);
export const parentOf = (node: Node): Element | null => ask(Node.prototype, "parentElement", node);
export const nodesIn = (node: Node): Node[] => Array.prototype.slice.call(ask<NodeListOf<ChildNode>>(Node.prototype, "childNodes", node)) as Node[];
export const rootOf = (node: Node): Node => Node.prototype.getRootNode.call(node);
export const contains = (el: Node, node: Node | null): boolean => Node.prototype.contains.call(el, node);
/** Whether `next` stands after `node` on the page. */
export const isBefore = (node: Node, next: Node): boolean => (Node.prototype.compareDocumentPosition.call(node, next) & 4) !== 0;
export const textOf = (node: Node): string => ask<string | null>(Node.prototype, "textContent", node) ?? "";
export const isInPage = (node: Node): boolean => ask(Node.prototype, "isConnected", node);

export const tagOf = (el: Element): string => ask(Element.prototype, "localName", el);
export const attr = (el: Element, name: string): string | null => Element.prototype.getAttribute.call(el, name);
export const has = (el: Element, name: string): boolean => Element.prototype.hasAttribute.call(el, name);
export const attributesOf = (el: Element): NamedNodeMap => ask(Element.prototype, "attributes", el);
export const is = (el: Element, selector: string): boolean => Element.prototype.matches.call(el, selector);
/** The nearest that matches, itself or one it is in: `closest`. */
export const nearest = (el: Element, selector: string): Element | null => Element.prototype.closest.call(el, selector);
/** How many elements stand in it, without a list of them. */
export const countIn = (el: Element): number => Element.prototype.getElementsByTagName.call(el, "*").length;
/** The fields and buttons of a form, wherever they stand. */
export const fieldsOf = (form: Element): Element[] => Array.from(ask<HTMLFormControlsCollection>(HTMLFormElement.prototype, "elements", form));
export const boxOf = (el: Element): DOMRect => Element.prototype.getBoundingClientRect.call(el);
/** Whether there is room in it to show anything. */
export const hasRoom = (el: Element): boolean => ask<number>(Element.prototype, "clientHeight", el) > 0 && ask<number>(Element.prototype, "clientWidth", el) > 0;
export const shadowOf = (el: Element): ShadowRoot | null => ask(Element.prototype, "shadowRoot", el);
/** What a shadow root belongs to; null for the page's own tree. */
export const hostOf = (node: Node): Element | null => (rootOf(node) as Partial<ShadowRoot>).host ?? null;

export function all(root: Node, selector: string): Element[] {
	const {prototype} = {1: Element, 9: Document}[typeOf(root)] ?? DocumentFragment;
	return Array.from(prototype.querySelectorAll.call(root, selector));
}
export const byId = (doc: Document, id: string): Element | null => Document.prototype.getElementById.call(doc, id);
export const first = (root: Node, selector: string): Element | null => all(root, selector)[0] ?? null;

export const docOf = (node: Node): Document => ask(Node.prototype, "ownerDocument", node);
export const bodyOf = (doc: Document): HTMLElement => ask(Document.prototype, "body", doc);
/** `<html>`. */
export const rootElementOf = (doc: Document): HTMLElement => ask(Document.prototype, "documentElement", doc);
export const focusedOf = (doc: Document): Element | null => ask(Document.prototype, "activeElement", doc);
export const titleOf = (doc: Document): string => ask(Document.prototype, "title", doc);
export const windowOf = (doc: Document): (Window & typeof globalThis) | null => ask(Document.prototype, "defaultView", doc);
export const scrollerOf = (doc: Document): Element | null => ask(Document.prototype, "scrollingElement", doc);
export const viewOf = (node: Node): (Window & typeof globalThis) | null => windowOf(docOf(node));
export const styleOf = (el: Element): CSSStyleDeclaration | undefined => viewOf(el)?.getComputedStyle(el);

/** What an element is drawn in: the slot it was given to, its parent, or the element whose shadow it stands in. */
export function drawnIn(el: Element): Element | null {
	return ask<Element | null>(Element.prototype, "assignedSlot", el) ?? parentOf(el) ?? hostOf(el);
}
/** Itself and everything it is drawn in, from the inside out. Marks count from anywhere up there. */
export function* upFrom(el: Element): Generator<Element> {
	for (let node: Element | null = el; node; node = drawnIn(node)) yield node;
}
