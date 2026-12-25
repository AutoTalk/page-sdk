/** What the host's code declared. With automatic mode off, nothing else on the page exists for the agent. */
import {isSecretElement, isShown, type ElementState} from "./dom.js";
import {
	isPageParamName, PAGE_ELEMENT_OPS, PAGE_ID_PATTERN,
	type DeclaredRisk, type PageAsks, type PageElementOp, type PageElementRole, type PageHostError, type PageRegionRole,
} from "./protocol.js";
import {askNow, strictest} from "./asking.js";
import type {Warn} from "./warnings.js";

/** An element, a function that finds it, or a ref. */
export type ElementSource = Element | (() => Element | null | undefined) | {readonly current: Element | null};
/** The options themselves, or a function giving the current ones (labels that follow the language, say). */
export type Live<T> = T | (() => T);
export type Unregister = () => void;

/**
 * Thrown by a handler to say why it refused; its words reach the model. It means that nothing was done, unless its code is
 * `unknown_outcome`. After any other error the agent is told that the outcome is unknown.
 */
export class PageActionError extends Error {
	readonly code: PageHostError;
	readonly reason: string;
	constructor(code: PageHostError, reason = "") {
		super(reason || code);
		this.name = "PageActionError";
		this.code = code;
		this.reason = reason;
	}
}

export interface ElementActionContext {
	element: Element;
	/** What to type or choose. */
	value?: string;
	/** Aborts when the person takes over, presses Stop, or the time is up. */
	signal: AbortSignal;
}
export type ElementHandler = (context: ElementActionContext) => unknown;

export interface ElementOptions {
	/** What the person sees it called. Confirmation cards are worded with it. */
	label: string;
	/** Read from the element when left out. */
	role?: PageElementRole;
	/** What the agent may do with it. Nothing by default: it is only seen. */
	ops?: readonly PageElementOp[];
	/** `confirm` for anything that saves, sends, deletes or pays: the person approves each time. */
	risk?: DeclaredRisk;
	/** Lets the agent read the current value (or whether it is checked). */
	share?: "value";
	/** Never read, never written. */
	secret?: boolean;
	/** Leaves its value and options out of every snapshot. */
	redact?: boolean;
	/** Your own way to do an op, for widgets that are not plain inputs and buttons. */
	handlers?: Partial<Record<PageElementOp, ElementHandler>>;
	/** The state of a custom widget, over what its element says. */
	state?: () => ElementState;
}

export interface RegionRow {
	/** Your own id for the row (`o_1042`). */
	key: string;
	cells: readonly string[];
	/** Which of the region's `rowActions` this row takes; all by default. */
	ops?: readonly PageElementOp[];
	risk?: DeclaredRisk;
}
export interface RowActionContext {
	rowKey: string;
	value?: string;
	signal: AbortSignal;
}
export interface RegionOptions {
	label: string;
	role?: PageRegionRole;
	columns?: readonly string[];
	/** The rows to share, at most `limit`: from your data, so a virtualized list works. Mask what the agent must not see. */
	rows?: (limit: number) => readonly RegionRow[] | {rows: readonly RegionRow[]; totalRows?: number};
	rowActions?: Partial<Record<PageElementOp, (context: RowActionContext) => unknown>>;
	/** For every row that doesn't say its own. */
	rowRisk?: DeclaredRisk;
	/** Other people wrote this text (notes, reviews): it is quoted to the agent, and declares nothing. */
	untrusted?: boolean;
	/** Shares the text shown in the region's element. Read-only; field values are never in it. */
	outline?: boolean;
}

export interface PageParamOptions {
	name: string;
	label: string;
	required?: boolean;
	/** Checked before your code runs; any plain value when left out. */
	type?: "string" | "number" | "boolean";
}
export interface RouteOptions {
	label: string;
	params?: readonly PageParamOptions[];
	/** Go there with your own router. Encode the params: they come from the model. */
	navigate: (params: Record<string, string>, context: {signal: AbortSignal}) => unknown;
}
export interface FunctionOptions {
	label: string;
	description: string;
	params?: readonly PageParamOptions[];
	risk: DeclaredRisk;
	/** What it returns goes to the agent as text or JSON, at most 2,000 characters. */
	run: (params: Record<string, string | number | boolean | null>, context: {signal: AbortSignal}) => unknown;
}
export interface LookOptions {
	label: string;
	/** Draws the region as a PNG, JPEG or WebP of at most 2 MB. Leave out every element of `redact`. */
	capture: (context: {element: Element | null; redact: Element[]; signal: AbortSignal}) => Blob | Promise<Blob>;
}
export interface MessageOptions {
	role?: "alert" | "status";
}

export function elementOf(source: ElementSource | undefined): Element | null {
	if (!source) return null;
	if (typeof source === "function") return source() ?? null;
	return "current" in source ? source.current : source;
}
export function current<T>(options: Live<T>): T {
	return typeof options === "function" ? (options as () => T)() : options;
}

export interface Entry<T> {
	id: string;
	source?: ElementSource;
	options: Live<T>;
}

/** Several components can hold one id for a moment (one leaving, one arriving): each removes only its own entry. */
class Shelf<T> {
	private readonly entries = new Map<string, Array<Entry<T>>>();

	add(entry: Entry<T>): Unregister {
		const stack = this.entries.get(entry.id) ?? [];
		stack.push(entry);
		this.entries.set(entry.id, stack);
		return () => {
			const left = (this.entries.get(entry.id) ?? []).filter((item) => item !== entry);
			if (left.length) this.entries.set(entry.id, left);
			else this.entries.delete(entry.id);
		};
	}
	has(id: string): boolean {
		return this.entries.has(id);
	}
	/** The newest entry whose element is shown, else the newest one on the page, else the newest. */
	get(id: string): Entry<T> | null {
		const newest = [...(this.entries.get(id) ?? [])].reverse();
		const on = (test: (el: Element) => boolean) => newest.find((entry) => {
			const el = elementOf(entry.source);
			return el !== null && test(el);
		});
		return on(isShown) ?? on((el) => el.isConnected) ?? newest[0] ?? null;
	}
	all(): Array<Entry<T>> {
		return [...this.entries.keys()].map((id) => this.get(id)!);
	}
}

export class Registry {
	readonly elements = new Shelf<ElementOptions>();
	readonly regions = new Shelf<RegionOptions>();
	readonly routes = new Shelf<RouteOptions>();
	readonly functions = new Shelf<FunctionOptions>();
	readonly looks = new Shelf<LookOptions>();
	readonly messages = new Set<{source: ElementSource; options: MessageOptions}>();
	readonly redactions = new Set<ElementSource>();
	private readonly harmless = new Set<ElementSource>();
	private readonly asks = new Set<{source: ElementSource; ask: Live<PageAsks>}>();
	private readonly asksGone = new Set<PageAsks>();

	constructor(private readonly warn: Warn, private readonly onChange: () => void) {}

	private add<T>(shelf: Shelf<T>, entry: Entry<T>): Unregister {
		if (!PAGE_ID_PATTERN.test(entry.id)) {
			// The host's mistake must not break the host's page: said, and left out.
			this.warn(`id:${entry.id}`, `"${entry.id}" is not a usable id (lowercase letters, digits and dashes, at most 64). It was not registered.`);
			return () => {};
		}
		const remove = shelf.add(entry);
		this.onChange();
		return () => {
			remove();
			this.onChange();
		};
	}

	addElement(id: string, source: ElementSource, options: Live<ElementOptions>): Unregister {
		// Remembers a password field as one, even if a "show password" button changes its type later.
		const el = elementOf(source);
		if (el) isSecretElement(el);
		return this.add(this.elements, {id, source, options});
	}
	addRegion(id: string, source: ElementSource | undefined, options: Live<RegionOptions>): Unregister {
		return this.add(this.regions, {id, source, options});
	}
	addRoute(id: string, options: Live<RouteOptions>): Unregister {
		return this.add(this.routes, {id, options});
	}
	addFunction(id: string, options: Live<FunctionOptions>): Unregister {
		return this.add(this.functions, {id, options});
	}
	addLook(id: string, source: ElementSource | undefined, options: Live<LookOptions>): Unregister {
		return this.add(this.looks, {id, source, options});
	}
	addMessage(source: ElementSource, options: MessageOptions): Unregister {
		const entry = {source, options};
		this.messages.add(entry);
		return () => void this.messages.delete(entry);
	}
	addRedaction(source: ElementSource): Unregister {
		// Wrapped, so two registrations of one ref are two entries.
		const entry = () => elementOf(source);
		this.redactions.add(entry);
		return () => void this.redactions.delete(entry);
	}
	addHarmless(source: ElementSource): Unregister {
		const entry = () => elementOf(source);
		this.harmless.add(entry);
		return () => void this.harmless.delete(entry);
	}
	harmlessElements(): Element[] {
		return [...this.harmless].map(elementOf).filter((el): el is Element => el !== null);
	}
	addAsk(source: ElementSource, ask: Live<PageAsks>): Unregister {
		const entry = {source, ask};
		this.asks.add(entry);
		return () => {
			const said = askNow(ask, this.warn);
			if (this.asks.delete(entry) && said) this.asksGone.add(said);
		};
	}
	/** All that the page's code says of a part, wherever that is, and what it said of parts that are gone: a dialog often takes the place of the one that opened it. */
	asksAnywhere(): PageAsks[] {
		return [...[...this.asks].map(({ask}) => askNow(ask, this.warn)).filter((said) => said !== undefined), ...this.asksGone];
	}
	/** The parts of the page that say for themselves how much is asked first. Of two that name one element, the stricter counts. */
	askAreas(): Map<Element, PageAsks> {
		const areas = new Map<Element, PageAsks>();
		for (const {source, ask} of this.asks) {
			const el = elementOf(source);
			const said = askNow(ask, this.warn);
			if (el?.isConnected && said) areas.set(el, strictest(said, areas.get(el) ?? said));
		}
		return areas;
	}
	/** How many areas name nothing on the page: a ref that was never put on an element. */
	get lostAreas(): number {
		return [...this.asks].filter(({source}) => !elementOf(source)).length;
	}
	redactedElements(): Element[] {
		return [...this.redactions].map(elementOf).filter((el): el is Element => el !== null);
	}
}

export function usableParams(params: readonly PageParamOptions[] | undefined): PageParamOptions[] {
	return (params ?? []).filter((param) => isPageParamName(param.name));
}
export function usableOps(ops: readonly unknown[] | undefined): PageElementOp[] {
	return PAGE_ELEMENT_OPS.filter((op) => ops?.includes(op));
}
