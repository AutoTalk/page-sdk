/** The page as declared, and as found: what is there now, and the snapshot of it. */
import {addressToken} from "./address.js";
import {editorWords, Finder, partOnScreen, partsOf, type Found, type Line, type Reading} from "./automatic.js";
import {tabSalt} from "./tab.js";
import {
	attributeRedacted, inferRole, isAttributeRedacted, isFieldRole, isInFront, isRealLink, isSecretElement, isShown, isSubmitLike, isTag, isWithin, openModal, outlineOf,
	readState, secretControls, type ElementState, type Modal,
} from "./dom.js";
import {
	cleanPageString, fitPageSnapshot, PAGE_PART_PATTERN, PAGE_TOOL_LIMITS as LIMITS, shapePageSnapshot, utf8Bytes,
	type DeclaredRisk, type PageAsks, type PageElementOp, type PageElementRole, type PageLine, type PageRisk, type PageSnapshot, type PageSnapshotElement,
} from "./protocol.js";
import {isWithheld, wordsIn} from "./names.js";
import {all, attr, boxOf, contains, first, has, is, nearest, parentOf, styleOf, tagOf, titleOf, upFrom, windowOf} from "./nodes.js";
import {hideSecrets} from "./secretText.js";
import {Holdings, seedNumbers} from "./holdings.js";
import {Living} from "./living.js";
import {ASKS_DEFAULT, strictest} from "./asking.js";
import {LAYERS, Openers, type AskWord} from "./openers.js";
import {tellAround} from "./teller.js";
import {isMarkedToAsk, opsOf, riskOf} from "./risk.js";
import {current, elementOf, PageActionError, usableOps, type ElementOptions, type Registry, type RegionOptions, type RegionRow} from "./registry.js";
import type {Warn} from "./warnings.js";

const ATTRIBUTE_SELECTOR = "[data-guide]";
const ANY_ATTRIBUTE_SELECTOR = "[data-guide], [data-agent-ops], [data-agent-risk], [data-agent-share], [data-agent-secret]";
/** Those that mean nothing without an id of the host's list, also where the SDK finds things by itself. */
const DECLARING_SELECTOR = "[data-agent-ops], [data-agent-share]";
const MESSAGE_SELECTOR = "[role=\"alert\"], [role=\"status\"]";
/** What a page announces by itself. A whole screen can be marked so too: only a short one is a message. */
const LIVE_SELECTOR = `${MESSAGE_SELECTOR}, output, [aria-live="polite"], [aria-live="assertive"]`;
/** What else is laid over a page, whose opener is not followed. */
const OVERLAYS = "[popover], [aria-modal=\"true\"], [role=\"tooltip\"]";
/** Kept for the stale check. A confirmation card can wait ten minutes while newer snapshots are taken. */
const REMEMBERED_SNAPSHOTS = 50;

export interface DeclaredElement {
	id: string;
	el: Element;
	role: PageElementRole;
	label: string;
	ops: PageElementOp[];
	risk: PageRisk;
	/** What an area around it, or its mark, says of asking first. */
	ask?: PageAsks;
	secret: boolean;
	share: boolean;
	redacted: boolean;
	handlers: NonNullable<ElementOptions["handlers"]>;
	state?: () => ElementState;
	/** Nobody declared it: the SDK found it. */
	found?: Found;
}
export interface DeclaredRow {
	key: string;
	cells: string[];
	ops: PageElementOp[];
	risk: DeclaredRisk;
}

/** Where the page is: two snapshots with different places are of different screens. */
interface Place {
	url: string;
	dialog: string | null;
	modal: Modal | null;
}
interface Remembered {
	place: Place;
	/** One fingerprint per element and row the snapshot really carried. */
	targets: Map<string, string>;
	/** The very elements that were found. */
	elements: Map<string, WeakRef<Element>>;
	/** Those of them that another one looked exactly like. */
	twins: Set<string>;
}

export interface PageOptions {
	doc: Document;
	attributeIds: ReadonlySet<string>;
	messages: "declared" | "page";
	getRoute?: () => string;
	getTitle?: () => string;
	getDialog?: () => string | null;
	/** How much is asked first in the whole app, when the host says it. */
	ask: () => PageAsks | undefined;
	chatFrame: () => Element | null;
	ownUi: () => Element[];
}

function shownAddress(link: Element): string {
	const {pathname, search} = link as HTMLAnchorElement;
	return `${pathname}${search}`;
}

/** What a thing the SDK found says of itself beyond its value. */
function foundFlags(el: Element): Pick<PageSnapshotElement, "expanded" | "current"> {
	const opens = tagOf(el) === "summary" ? String((parentOf(el) as Partial<HTMLDetailsElement> | null)?.open === true) : attr(el, "aria-expanded");
	const here = attr(el, "aria-current");
	return {...(opens === "true" || opens === "false" ? {expanded: opens === "true"} : {}), ...(here && here !== "false" ? {current: true} : {})};
}

const rowTarget = (region: string, key: string) => `${region}\n${key}`;

/** The child of `body` that `el` stands in, also through shadow roots. */
function partOfBody(el: Element): Element | undefined {
	return [...upFrom(el)].find((node) => is(node, "body > *"));
}

export class Page {
	private readonly remembered = new Map<string, Remembered>();
	private count = 0;
	/** Snapshot ids of two loads of the page must not meet. */
	private readonly series: string;
	private readonly finder: Finder;
	private readonly openers: Openers;
	private readonly living = new Living();
	/** Private, or not the page's own. */
	private readonly skip: (el: Element) => boolean;
	/** Whether the request under way may read and use what nobody declared. */
	automatic = false;
	/** The part of `body` that held the first area: the app's own. */
	private home: Element | undefined;
	/** Whether what stands around a press is read, to tell records apart: only what the SDK finds by itself needs it. */
	private tells = true;

	constructor(private readonly registry: Registry, private readonly options: PageOptions, private readonly warn: Warn, series: string) {
		this.series = series.replace(/[^A-Za-z0-9]/gu, "").slice(0, 6);
		seedNumbers(tabSalt());
		let withheld: ReadonlySet<Element> = new Set();
		let declared: ReadonlyMap<Element, {id: string; open: boolean}> = new Map();
		let own: ReadonlySet<Element> = new Set(options.ownUi());
		const {clocks, feeds} = this.living;
		this.skip = (el) => withheld.has(el) || has(el, "data-agent-redact");
		const isForeign = (el: Element) => own.has(el);
		const holdings = () => {
			own = new Set(options.ownUi());
			withheld = new Set([...this.registry.redactedElements(), ...own]);
			return new Holdings(isForeign, clocks, feeds, this.skip);
		};
		this.openers = new Openers({
			doc: options.doc,
			tellOf: (el) => {
				if (!this.tells) return {sign: "", words: ""};
				declared = this.declaredPlaces();
				return tellAround(el, holdings(), (record) => this.finder.written(record));
			},
			asksOf: (el) => this.asksAround(el) ?? "app",
			heldBy: (layer) => holdings().of(layer).read.toString(),
			isForeign: (el) => isWithin(el, options.ownUi()),
			holdsForeign: (el) => options.ownUi().some((own) => contains(el, own)),
			passes: (node, box) => this.living.passes(node, box),
			isChatShown: () => {
				const frame = options.chatFrame();
				const view = windowOf(options.doc);
				if (!frame || !view || !isShown(frame) || [...upFrom(frame)].some((box) => styleOf(box)?.opacity === "0")) return false;
				const {left, right, top, bottom, height} = boxOf(frame);
				return height > 0 && right > 0 && bottom > 0 && left < view.innerWidth && top < view.innerHeight;
			},
		});
		this.finder = new Finder({
			doc: options.doc,
			salt: tabSalt,
			route: () => this.route(),
			modal: () => {
				// Asked once, as a reading starts: what is private and what is declared can change until then.
				own = new Set(options.ownUi());
				withheld = new Set([...this.registry.redactedElements(), ...own]);
				declared = this.declaredPlaces();
				return this.modal();
			},
			skip: this.skip,
			declared: (el) => declared.get(el) ?? null,
			taken: (id) => registry.elements.has(id) || registry.regions.has(id) || options.attributeIds.has(id),
			foreign: isForeign,
			openers: this.openers,
			clocks,
			feeds,
		});
	}

	/** Follows what is pressed, to know what a menu or a dialog is about, and what the page does by itself. Until the answer is called. */
	watch(automatic: boolean): () => void {
		this.tells = automatic;
		const stops = [this.openers.watch(), this.living.watch(this.options.doc)];
		return () => stops.forEach((stop) => stop());
	}

	/** The agent is about to use `el`, or something of the app that has no element: what opens by that belongs to it, with a press or without. */
	uses(el: Element | null): void {
		this.openers.used(el);
	}
	/** While the agent does something: what is pressed meanwhile counts as pressed by it. */
	async acts<T>(run: () => Promise<T>): Promise<T> {
		this.openers.acting = true;
		try {
			return await run();
		} finally {
			this.openers.acting = false;
		}
	}

	/** Where the declared things stand, for a reading to name them there instead of reading them. */
	private declaredPlaces(): Map<Element, {id: string; open: boolean}> {
		const places = new Map<Element, {id: string; open: boolean}>();
		for (const {id, el, role, ops, secret, redacted} of this.elements()) places.set(el, {id, open: role === "group" && !ops.length && !secret && !redacted});
		for (const entry of this.registry.regions.all()) {
			const el = elementOf(entry.source);
			const {rows, outline, untrusted} = current(entry.options);
			// One that only has a name leaves what is in it to be read.
			if (el && (rows || outline || untrusted)) places.set(el, {id: entry.id, open: false});
		}
		return places;
	}

	// ── What asks first ──

	private asksInAll(): PageAsks {
		return this.options.ask() ?? ASKS_DEFAULT;
	}
	/**
	 * The word of the closest area around it; undefined where only the whole app's counts. A dialog or a menu is about the button that opened it,
	 * and is often drawn at the page's end, outside of every area: the word around that button counts, with the one around the layer itself where
	 * there is any. In doubt that is every button that can have opened it, and outside of every area the strictest said anywhere: a payment must not miss its question.
	 */
	private asksAround(el: Element): PageAsks | undefined {
		const areas = this.registry.askAreas();
		if (!this.home?.isConnected) this.home = [...areas.keys()].filter((area) => ![...upFrom(area)].some((node) => is(node, `${LAYERS}, ${OVERLAYS}`)))
			.map(partOfBody).find((part) => part !== undefined);
		const anywhere = this.registry.asksAnywhere();
		if (!anywhere.length && !this.openers.knowAsks) return undefined;
		/** Around the buttons that opened the layers it is in, or can have. */
		const words: AskWord[] = [];
		let known = false;
		let apart = false;
		const path = [...upFrom(el)];
		for (const node of path) {
			const said = areas.get(node);
			if (said) return this.strictestOf([said, ...words]);
			if (!is(node, LAYERS)) {
				apart ||= is(node, OVERLAYS);
				continue;
			}
			const opened = this.openers.asks(node);
			known ||= opened.sure;
			apart ||= !opened.sure;
			words.push(...opened.words);
		}
		// One nobody knows the button of, in a layer whose button is known, is of that.
		if (known) return words.every((word) => word === "app") ? undefined : this.strictestOf(words);
		// Laid over the page by something that says no role: a box of its own, beside the part of the page that has the areas, or had them.
		const root = partOfBody(el);
		const isBeside = areas.size ? [...areas.keys()].every((area) => root && !contains(root, area)) : this.home !== undefined && root !== this.home;
		apart ||= isBeside && path.some((node) => ["fixed", "absolute"].includes(styleOf(node)?.position ?? ""));
		return apart ? this.strictestOf(["app", ...anywhere, ...words]) : undefined;
	}
	private strictestOf(words: readonly AskWord[]): PageAsks {
		return strictest("never", ...words.map((word) => word === "app" ? this.asksInAll() : word));
	}
	/** `marked`: the page's code or its HTML says that it must ask, and so it does where nothing else would. */
	private asksOf(el: Element, marked: boolean): {ask?: PageAsks} {
		const around = this.asksAround(el);
		const ask = marked ? strictest(around ?? this.asksInAll(), "important") : around;
		return ask ? {ask} : {};
	}

	// ── Finding what was declared ──

	private untrustedElements(): Element[] {
		return this.registry.regions.all()
			.filter((entry) => current(entry.options).untrusted)
			.map((entry) => elementOf(entry.source))
			.filter((el): el is Element => el !== null);
	}

	/**
	 * The element whose `data-guide` is `id`, only for ids in the host's list. Markup other people wrote can carry a
	 * listed id too: one inside an untrusted region never counts, and two shown elements with one id count as none.
	 */
	private byAttribute(id: string): Element | null {
		if (!this.options.attributeIds.has(id)) return null;
		const untrusted = this.untrustedElements();
		// The attribute is compared; no selector is built from the id.
		const found = all(this.options.doc, ATTRIBUTE_SELECTOR)
			.filter((el) => attr(el, "data-guide") === id && !isWithin(el, untrusted));
		const shown = found.filter(isShown);
		if (shown.length > 1) {
			this.warn(`twice:${id}`, `${shown.length} shown elements carry data-guide="${id}". The agent sees none of them.`);
			return null;
		}
		return shown[0] ?? found[0] ?? null;
	}

	private reading: Reading | null = null;
	/**
	 * Read afresh each time: an element kept from before could show another record by now. One reading serves what is asked in
	 * one go, before the page's own code can run again.
	 */
	private read(): Reading {
		if (!this.reading) {
			this.reading = this.finder.read();
			queueMicrotask(() => {
				this.reading = null;
			});
		}
		return this.reading;
	}
	private found(id: string): DeclaredElement | null {
		const one = this.automatic ? this.read().found.get(id) : undefined;
		return one ? this.asElement(one) : null;
	}
	private asElement(one: Found): DeclaredElement {
		const ops = opsOf(one);
		return {
			id: one.id, el: one.el, role: one.role, label: one.label, ops, risk: ops.length ? riskOf(one, isWithin(one.el, this.registry.harmlessElements())) : "none",
			...this.asksOf(one.el, isMarkedToAsk(one.el) || isMarkedToAsk(one.of)),
			secret: one.secret, share: true, redacted: false, handlers: {}, found: one,
		};
	}

	element(id: string): DeclaredElement | null {
		return this.declaredElement(id) ?? this.found(id);
	}
	/** The same outside a request, for whoever knows whether what nobody declared may be looked up. */
	lookUp(id: string, automatic: boolean): DeclaredElement | null {
		const before = this.automatic;
		this.automatic = automatic;
		try {
			return this.element(id);
		} finally {
			this.automatic = before;
		}
	}
	private declaredElement(id: string): DeclaredElement | null {
		const entry = this.registry.elements.get(id);
		let el: Element | null;
		let options: ElementOptions;
		if (entry) {
			// The host's code wins over any attribute.
			el = elementOf(entry.source);
			options = current(entry.options);
		} else {
			el = this.byAttribute(id);
			if (!el) return null;
			const risk = attr(el, "data-agent-risk");
			options = {
				label: attr(el, "data-guide-label") ?? "",
				ops: usableOps(attr(el, "data-agent-ops")?.split(/[\s,]+/u)),
				// Where the page is read by itself, HTML only ever raises a risk: other people's can carry a listed id too. Nowhere does it lower a mark around it.
				...(risk !== null && !(risk === "none" && (this.automatic || isMarkedToAsk(el))) ? {risk: risk as DeclaredRisk} : {}),
				...(attr(el, "data-agent-share") === "value" ? {share: "value"} : {}),
				secret: has(el, "data-agent-secret"),
			};
		}
		if (!el?.isConnected) return null;
		const role = options.role ?? inferRole(el);
		const secret = options.secret === true || isSecretElement(el, role);
		const label = cleanPageString(options.label, LIMITS.label) || id;
		return {
			id,
			el,
			role,
			label,
			ops: secret ? [] : usableOps(options.ops),
			// A submit button nobody classified saves something: it asks. So does, now that the page is read by what it says, one
			// whose own words say that it does.
			// A mark in the HTML around it only raises it. All of this holds whatever the mode: nothing else asks about such a button.
			risk: options.risk === undefined ? (isSubmitLike(el) || isMarkedToAsk(el) || riskOf({el, of: el, role, label, icon: false, said: `${label} ${wordsIn(el, this.skip)}`, record: null, area: false}) === "confirm" ? "confirm" : "none") : options.risk === "none" ? "none" : "confirm",
			...this.asksOf(el, options.risk === undefined ? isMarkedToAsk(el) : options.risk !== "none"),
			secret,
			share: options.share === "value",
			redacted: options.redact === true || isAttributeRedacted(el) || isWithin(el, this.registry.redactedElements()),
			handlers: options.handlers ?? {},
			...(options.state ? {state: options.state} : {}),
		};
	}

	private elements(): DeclaredElement[] {
		const ids = new Set([...this.registry.elements.all().map((entry) => entry.id), ...this.options.attributeIds]);
		return [...ids]
			.map((id) => this.declaredElement(id))
			.filter((element): element is DeclaredElement => element !== null)
			.sort((a, b) => a.el === b.el ? 0 : a.el.compareDocumentPosition(b.el) & 4 ? -1 : 1);
	}

	/** Shown, and not behind an open modal. */
	isReachable(el: Element, modal: Modal | null = this.modal()): boolean {
		return isShown(el) && isInFront(el, modal);
	}
	private modal(): Modal | null {
		return openModal(this.options.doc, this.options.chatFrame(), this.options.ownUi(), this.automatic);
	}

	/** Undefined for a secret one: its state is never read. `brief`: with no more choices than a snapshot holds. */
	stateOf(element: DeclaredElement, brief = false): ElementState | undefined {
		if (element.secret) return undefined;
		const most = brief ? LIMITS.options : Infinity;
		if (!element.found) return {...readState(element.el, undefined, most), ...element.state?.()};
		const {el, of} = element.found;
		// A private choice, and one whose value is a key: neither shown nor to be chosen.
		const isPrivate = (option: Element) => [option, parentOf(option)].some((node) => node !== null && this.skip(node));
		const state = readState(of, (option) => !isPrivate(option) && hideSecrets((option as HTMLOptionElement).value) === (option as HTMLOptionElement).value, most);
		const editor = attr(el, "contenteditable");
		if (editor !== null && editor !== "false") state.value = editorWords(el, this.skip);
		if (state.options && isTag(of, "select")) {
			state.options = state.options.map(({value, label}) => ({value, label: hideSecrets(label)}));
			if (Array.from(of.selectedOptions).some(isPrivate)) delete state.value;
		}
		if (state.value !== undefined) state.value = hideSecrets(state.value);
		// A tab says which one is chosen, a toggle whether it is on, in words of their own.
		for (const said of ["aria-selected", "aria-pressed"]) if (state.checked === undefined && has(el, said)) state.checked = attr(el, said) === "true";
		return state;
	}

	region(id: string): {options: RegionOptions; el: Element | null} | null {
		const entry = this.registry.regions.get(id);
		return entry ? {options: current(entry.options), el: elementOf(entry.source)} : null;
	}

	rowsOf(options: RegionOptions, limit: number, el: Element | null): {rows: DeclaredRow[]; totalRows?: number} {
		if (!options.rows) return {rows: []};
		const answer = options.rows(limit);
		const {rows, totalRows} = "rows" in answer ? answer : {rows: answer as readonly RegionRow[], totalRows: undefined};
		const able = usableOps(Object.keys(options.rowActions ?? {}));
		const seen = new Set<string>();
		const declared: DeclaredRow[] = [];
		const marked = el !== null && isMarkedToAsk(el);
		for (const row of rows.slice(0, limit)) {
			const key = cleanPageString(row.key, LIMITS.rowKey);
			if (!key || seen.has(key)) continue;
			seen.add(key);
			const risk = row.risk ?? options.rowRisk ?? (marked ? "confirm" : "none");
			declared.push({
				key,
				cells: row.cells.slice(0, LIMITS.columns).map((cell) => cleanPageString(cell, LIMITS.cell) ?? ""),
				ops: row.ops ? able.filter((op) => row.ops?.includes(op)) : able,
				risk: risk === "none" ? "none" : "confirm",
			});
		}
		return {rows: declared, ...(totalRows !== undefined ? {totalRows} : {})};
	}

	/** What a picture of `root` must not show. */
	redactedWithin(root: Element | null): Element[] {
		const scope = root ?? this.options.doc;
		return [...new Set([...attributeRedacted(scope), ...secretControls(scope), ...this.withheld()])];
	}
	/** The parts the host's code withholds: redactions, and elements declared secret or redacted. */
	private withheld(): Element[] {
		return [...this.registry.redactedElements(), ...this.elements().filter((element) => element.secret || element.redacted).map((element) => element.el)];
	}

	// ── The snapshot ──

	route(): string {
		return this.options.getRoute?.() ?? this.options.doc.location.pathname;
	}

	private place(): Place {
		const modal = this.modal();
		return {
			// The whole address: `?id=5` and `?id=6` are different screens, though the snapshot's route names only the path.
			url: `${this.options.getRoute?.() ?? ""}\n${this.options.doc.location.href}`,
			// The page's own words for it only when the host gives them.
			dialog: this.options.getDialog ? this.options.getDialog() : modal ? "open" : null,
			modal,
		};
	}

	private fingerprint(element: DeclaredElement, state: ElementState | undefined): string {
		const {found} = element;
		const shared = element.share && !element.redacted ? [state?.value ?? null, state?.checked ?? null] : [];
		// An id says little of a field's row, for it to stay while others are filled in, and one that is the page's own name for a
		// thing says nothing of the record that is for by now.
		return JSON.stringify([element.label, element.risk, element.ask ?? this.asksInAll(), state?.disabled === true, ...shared, ...(found ? [found.strict] : [])]);
	}

	private rowPrint({cells, risk}: DeclaredRow, el: Element | null): string {
		return JSON.stringify([cells, risk, (el && this.asksAround(el)) ?? this.asksInAll()]);
	}

	/** An element as the snapshot says it. */
	private described(element: DeclaredElement, state: ElementState | undefined): PageSnapshotElement {
		const {found} = element;
		const base: PageSnapshotElement = {
			id: element.id, role: element.role, label: element.label, ops: element.ops, risk: element.risk, ...(element.ask ? {ask: element.ask} : {}),
			...(found ? {auto: true, ...(element.risk === "unsure" ? {kind: found.kind} : {}), ...(found.same && element.ops.length ? {same: found.same} : {})} : {}),
		};
		if (!state) return base;
		const flags = {
			...(state.required ? {required: true} : {}),
			...(state.disabled ? {disabled: true} : {}),
			...(state.invalid ? {invalid: true} : {}),
			...(found ? foundFlags(found.el) : {}),
		};
		if (element.redacted) return {...base, ...flags};
		return {
			...base,
			...flags,
			...(element.share
				? {...(state.value !== undefined ? {value: state.value} : {}), ...(state.checked !== undefined ? {checked: state.checked} : {})}
				: state.value ? {filled: true} : {}),
			...(state.options ? {options: state.options} : {}),
			...(state.min !== undefined ? {min: state.min} : {}),
			...(state.max !== undefined ? {max: state.max} : {}),
		};
	}

	/** Whether `region` asks for a part of the page rather than for something declared. */
	isPart(region: string): boolean {
		return this.automatic && PAGE_PART_PATTERN.test(region);
	}

	/**
	 * `used` is what the request before it was about: its part is the one shown, and it is in the snapshot whatever the part,
	 * as `include` is.
	 */
	snapshot({region, rows = LIMITS.rows, include = [], used = []}: {region?: string; rows?: number; include?: readonly string[]; used?: readonly string[]} = {}): PageSnapshot {
		const {doc} = this.options;
		const place = this.place();
		const prints = new Map<string, string>();
		let cut = false;
		const describe = (element: DeclaredElement): PageSnapshotElement => {
			const state = this.stateOf(element, true);
			prints.set(element.id, this.fingerprint(element, state));
			return this.described(element, state);
		};
		const declared = this.elements().filter((element) => this.isReachable(element.el, place.modal)).map(describe);
		const read = this.automatic ? this.readPart(this.read(), region, [...used, ...include], describe) : null;
		if (read?.parts === 0 && region !== undefined && this.isPart(region)) throw new PageActionError("unknown_target", "The page has no such part now.");
		// What the request is about is never the one left out.
		const elements = read ? [...read.elements.slice(0, read.needed), ...declared, ...read.elements.slice(read.needed)] : declared;

		const redacted = this.withheld();
		const untrusted = this.untrustedElements();
		const regions = this.registry.regions.all().filter((entry) => region === undefined || entry.id === region).flatMap((entry) => {
			const options = current(entry.options);
			const el = elementOf(entry.source);
			// A region with an element is there when its element is; one without is the host's data alone.
			if (entry.source && (!el || !this.isReachable(el, place.modal))) return [];
			const hidden = el !== null && (isAttributeRedacted(el) || isWithin(el, redacted));
			let listed: ReturnType<Page["rowsOf"]> = {rows: []};
			if (!hidden) {
				try {
					listed = this.rowsOf(options, Math.min(rows, LIMITS.rows), el);
				} catch (error) {
					console.error(`[page-sdk] the rows of "${entry.id}" could not be read`, error);
				}
			}
			for (const row of listed.rows) prints.set(rowTarget(entry.id, row.key), this.rowPrint(row, el));
			const ask = el ? this.asksAround(el) : undefined;
			// A third party's words inside a region of the page's own would lose their mark: they are left out of it.
			const others = options.untrusted ? [] : untrusted;
			const text = options.outline && el && !hidden
				? outlineOf(el, (node) => isAttributeRedacted(node) || isWithin(node, redacted) || isWithin(node, others))
				: "";
			return [{
				id: entry.id,
				role: options.role ?? (options.rows ? "table" : "region"),
				label: cleanPageString(options.label, LIMITS.label) || entry.id,
				columns: options.columns ?? [],
				...listed,
				untrusted: options.untrusted === true,
				...(ask ? {ask} : {}),
				...(text ? {text} : {}),
			}];
		});

		const messages = this.messageElements()
			.filter(({el}) => isShown(el) && !isWithin(el, untrusted) && !isWithheld(el, this.skip) && !isWithin(el, this.options.ownUi()))
			.map(({el, role, live}) => ({role, live, text: hideSecrets(outlineOf(el, (node) => isAttributeRedacted(node) || isWithin(node, redacted) || isWithin(node, untrusted)))}))
			.filter(({text, live}) => text && !(live && text.length > LIMITS.message))
			.map(({role, text}) => ({role, text}));

		if (elements.length > LIMITS.elements || regions.length > LIMITS.regions || messages.length > LIMITS.messages) cut = true;
		this.count += 1;
		const raw = {
			snapshotId: `s_${this.series}_${this.count}`,
			// A path can hold a key too (`/invite/…`). Nobody chose to send this one.
			route: this.automatic ? hideSecrets(this.route()) : this.route(),
			// Always the real one: a `getRoute` may leave out what tells two screens apart.
			address: addressToken(tabSalt(), doc.location),
			title: this.automatic ? hideSecrets(this.options.getTitle?.() ?? titleOf(doc)) : this.options.getTitle?.() ?? titleOf(doc),
			dialog: place.dialog,
			truncated: cut,
			elements: elements.slice(0, LIMITS.elements),
			messages,
			regions,
			...(read ? {page: read.page} : {}),
		};
		// The route is the host's to say; one that is not a path must not cost the whole answer.
		const snapshot = fitPageSnapshot(shapePageSnapshot(raw) ?? shapePageSnapshot({...raw, route: "/"})!);

		const carried = new Map<string, string>();
		const keep = (target: string) => {
			const print = prints.get(target);
			if (print !== undefined) carried.set(target, print);
		};
		for (const element of snapshot.elements) keep(element.id);
		for (const shown of snapshot.regions) for (const row of shown.rows) keep(rowTarget(shown.id, row.key));
		const things = [...read?.found.values() ?? []];
		this.remembered.set(snapshot.snapshotId, {
			place, targets: carried, elements: new Map(things.map(({id, el}) => [id, new WeakRef(el)])), twins: new Set(things.filter(({twin}) => twin).map(({id}) => id)),
		});
		for (const old of this.remembered.keys()) {
			if (this.remembered.size <= REMEMBERED_SNAPSHOTS) break;
			this.remembered.delete(old);
		}
		return snapshot;
	}

	/** One part of what the finder read, with everything it names. */
	private readPart(reading: Reading, region: string | undefined, needed: readonly string[], describe: (element: DeclaredElement) => PageSnapshotElement) {
		const described = new Map<Found, PageSnapshotElement>();
		const say = (one: Found) => {
			let said = described.get(one);
			if (!said) described.set(one, said = describe(this.asElement(one)));
			return said;
		};
		for (const {el, label, role, icon} of reading.found.values()) {
			if (icon) this.warn(`icon:${el.outerHTML.slice(0, 200)}`, `A button has only an icon (${label}) and no name, so the agent can't be sure what it does, and most of those ask each time. Give it an aria-label: ${el.outerHTML.slice(0, 120)}`);
			if (!label) this.warn(`name:${el.outerHTML.slice(0, 200)}`, `A ${isFieldRole(role) ? "field" : "button"} has no name, so the agent can't tell what it is${isFieldRole(role) ? "" : ", and asks each time it uses it"}. Give it a label or an aria-label: ${el.outerHTML.slice(0, 120)}`);
		}
		const {parts, more} = partsOf(reading.lines, (one) => utf8Bytes(say(one)));
		const asked = region !== undefined ? Number(PAGE_PART_PATTERN.exec(region)?.[1] ?? 0) : 0;
		const holds = (id: string) => parts.findIndex(({lines}) => lines.some((line) => line.pieces.some((piece) => typeof piece !== "string" && ("declared" in piece ? piece.declared : piece.id) === id)));
		const about = needed.map(holds).filter((i) => i >= 0).at(-1);
		const view = windowOf(this.options.doc);
		const index = asked ? asked - 1 : about ?? (view ? partOnScreen(parts, view) : 0);
		const part = parts[index];

		const places: string[] = [];
		const found = new Map<string, Found>();
		const elements = new Map<string, PageSnapshotElement>();
		const add = (one: Found) => {
			if (elements.has(one.id)) return;
			const said = {...say(one)};
			// A link that asks every time says where it leads: its words can say anything.
			const place = said.risk === "confirm" && isRealLink(one.el) ? [hideSecrets(shownAddress(one.el)), one.place].filter(Boolean).join(" | ").slice(0, LIMITS.place) : one.place;
			const known = places.indexOf(place);
			if (place && (known >= 0 || places.length < LIMITS.places)) said.at = known >= 0 ? known : places.push(place) - 1;
			elements.set(one.id, said);
			found.set(one.id, one);
		};
		for (const id of needed) {
			const one = reading.found.get(id);
			if (one) add(one);
		}
		const askedFor = elements.size;
		const write = (lines: readonly Line[]): PageLine[] => lines.map((line) => line.pieces.map((piece) => {
			if (typeof piece === "string") return piece;
			if ("declared" in piece) return {id: piece.declared};
			add(piece);
			return {id: piece.id};
		}));
		const menu = write(reading.menu);
		return {
			parts: part ? parts.length : 0,
			page: {part: part ? index + 1 : 1, parts: parts.map(({name}) => name), more: more || reading.more, menu, lines: write(part?.lines ?? []), places},
			elements: [...elements.values()],
			/** How many of them, from the first, the request asked for. */
			needed: askedFor,
			found,
		};
	}

	private messageElements(): Array<{el: Element; role: "alert" | "status"; live?: true}> {
		const roleOf = (el: Element) => attr(el, "role") === "status" ? "status" as const : "alert" as const;
		const declared = [...this.registry.messages].flatMap(({source, options}) => {
			const el = elementOf(source);
			return el ? [{el, role: options.role ?? roleOf(el)}] : [];
		});
		const known = declared.map((entry) => entry.el);
		if (this.automatic) {
			const live = all(this.options.doc, LIVE_SELECTOR).filter((el) => {
				const around = parentOf(el);
				return !isWithin(el, known) && !(around && nearest(around, LIVE_SELECTOR));
			});
			return [...declared, ...live.map((el) => ({el, live: true as const, role: attr(el, "role") === "alert" || attr(el, "aria-live") === "assertive" ? "alert" as const : "status" as const}))];
		}
		if (this.options.messages !== "page") return declared;
		const found = all(this.options.doc, MESSAGE_SELECTOR).filter((el) => !isWithin(el, known));
		return [...declared, ...found.map((el) => ({el, role: roleOf(el)}))];
	}

	// ── Is it still the page the agent read? ──

	private isSamePlace(seen: Place, now: Place): boolean {
		return seen.url === now.url && seen.dialog === now.dialog && seen.modal?.el === now.modal?.el;
	}
	isPlaceStale(snapshotId: string): boolean {
		const seen = this.remembered.get(snapshotId)?.place;
		return !seen || !this.isSamePlace(seen, this.place());
	}
	isElementStale(snapshotId: string, element: DeclaredElement): boolean {
		let seen = this.remembered.get(snapshotId);
		if (element.found && !seen?.targets.has(element.id)) {
			// Of a long page the snapshot holds one part: this may have been read with another one, on the same screen.
			const now = this.place();
			seen = [...this.remembered.values()].reverse().find((old) => old.targets.has(element.id) && this.isSamePlace(old.place, now));
		}
		// Where another looked the same, then or now, the id alone can't tell which one was read.
		if (element.found && (element.found.twin || seen?.twins.has(element.id)) && seen?.elements.get(element.id)?.deref() !== element.el) return true;
		return seen?.targets.get(element.id) !== this.fingerprint(element, this.stateOf(element, true));
	}
	isRowStale(snapshotId: string, region: string, row: DeclaredRow): boolean {
		return this.remembered.get(snapshotId)?.targets.get(rowTarget(region, row.key)) !== this.rowPrint(row, this.region(region)?.el ?? null);
	}

	// ── For the developer ──

	checkDeclarations(automatic: boolean): void {
		if (automatic && first(this.options.doc, "[data-agent-risk=\"none\"]")) {
			this.warn("risk-none", "data-agent-risk=\"none\" does nothing: any HTML on the page could carry it, also a customer's. Say it in code, with registerHarmless(element) or risk: \"none\" on what you declare.");
		}
		if (this.registry.lostAreas) this.warn("ask-lost", "A part registered with registerAsk or useAgentAsk is not on the page, so what it says of asking has no effect. Is its ref on an element?");
		for (const {id, options, source} of this.registry.regions.all()) {
			const el = elementOf(source);
			if (!current(options).untrusted || ((el && this.asksAround(el)) ?? this.asksInAll()) !== "never") continue;
			this.warn(`never:${id}`, `"${id}" shows what other people wrote, and nothing asks first there (ask: "never"). Their text could talk the agent into something, and nobody would be asked.`);
		}
		for (const {id, options: live} of this.registry.elements.all()) {
			const element = this.element(id);
			if (element) this.checkElement(element, current(live).label, current(live).risk !== undefined, current(live).ops);
		}
		for (const id of this.options.attributeIds) {
			if (this.registry.elements.has(id)) continue;
			const element = this.element(id);
			if (element) this.checkElement(element, attr(element.el, "data-guide-label") ?? "", has(element.el, "data-agent-risk"), usableOps(attr(element.el, "data-agent-ops")?.split(/[\s,]+/u)));
		}
		all(this.options.doc, automatic ? DECLARING_SELECTOR : ANY_ATTRIBUTE_SELECTOR).forEach((el) => {
			const id = attr(el, "data-guide") ?? "";
			if (this.options.attributeIds.has(id) || this.registry.elements.has(id)) return;
			this.warn(`attribute:${id}`, `An element carries ${id ? `data-guide="${id}"` : "data-agent-* without data-guide"}, which is not in attributeIds. The agent ignores it.`);
		});
	}

	private checkElement(element: DeclaredElement, label: string, hasRisk: boolean, ops: readonly PageElementOp[] | undefined): void {
		const {id} = element;
		if (!label.trim()) this.warn(`label:${id}`, `"${id}" has no label${isFieldRole(element.role) ? ": the agent cannot tell what this field is" : ""}.`);
		if (!hasRisk && isSubmitLike(element.el)) this.warn(`risk:${id}`, `"${id}" is a submit button without a risk. It is treated as risk: "confirm"; say which one it is.`);
		if (element.secret && ops?.length) this.warn(`secret:${id}`, `"${id}" is a password, file, card, one-time-code or secret field. The agent can never read or use it, whatever ops it declares.`);
	}
}
