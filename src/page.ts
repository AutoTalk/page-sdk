/** The page as declared: finds the declared elements now, and writes the snapshot of them. */
import {addressToken} from "./address.js";
import {tabSalt} from "./tab.js";
import {
	attributeRedacted, inferRole, isAttributeRedacted, isFieldRole, isInFront, isSecretElement, isShown, isSubmitLike, isWithin, openModal, outlineOf, readState,
	secretControls, type ElementState, type Modal,
} from "./dom.js";
import {
	cleanPageString, fitPageSnapshot, PAGE_TOOL_LIMITS as LIMITS, shapePageSnapshot,
	type PageElementOp, type PageElementRole, type PageRisk, type PageSnapshot,
} from "./protocol.js";
import {current, elementOf, usableOps, type ElementOptions, type Registry, type RegionOptions, type RegionRow} from "./registry.js";
import type {Warn} from "./warnings.js";

const ATTRIBUTE_SELECTOR = "[data-guide]";
const ANY_ATTRIBUTE_SELECTOR = "[data-guide], [data-agent-ops], [data-agent-risk], [data-agent-share], [data-agent-secret]";
const MESSAGE_SELECTOR = "[role=\"alert\"], [role=\"status\"]";
/** Kept for the stale check. A confirmation card can wait ten minutes while newer snapshots are taken. */
const REMEMBERED_SNAPSHOTS = 50;

export interface DeclaredElement {
	id: string;
	el: Element;
	role: PageElementRole;
	label: string;
	ops: PageElementOp[];
	risk: PageRisk;
	secret: boolean;
	share: boolean;
	redacted: boolean;
	handlers: NonNullable<ElementOptions["handlers"]>;
	state?: () => ElementState;
}
export interface DeclaredRow {
	key: string;
	cells: string[];
	ops: PageElementOp[];
	risk: PageRisk;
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
}

export interface PageOptions {
	doc: Document;
	attributeIds: ReadonlySet<string>;
	messages: "declared" | "page";
	getRoute?: () => string;
	getTitle?: () => string;
	getDialog?: () => string | null;
	chatFrame: () => Element | null;
	ownUi: () => Element[];
}

const rowTarget = (region: string, key: string) => `${region}\n${key}`;

export class Page {
	private readonly remembered = new Map<string, Remembered>();
	private count = 0;
	/** Snapshot ids of two loads of the page must not meet. */
	private readonly series: string;

	constructor(private readonly registry: Registry, private readonly options: PageOptions, private readonly warn: Warn, series: string) {
		this.series = series.replace(/[^A-Za-z0-9]/gu, "").slice(0, 6);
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
		const found = Array.from(this.options.doc.querySelectorAll(ATTRIBUTE_SELECTOR))
			.filter((el) => el.getAttribute("data-guide") === id && !isWithin(el, untrusted));
		const shown = found.filter(isShown);
		if (shown.length > 1) {
			this.warn(`twice:${id}`, `${shown.length} shown elements carry data-guide="${id}". The agent sees none of them.`);
			return null;
		}
		return shown[0] ?? found[0] ?? null;
	}

	element(id: string): DeclaredElement | null {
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
			options = {
				label: el.getAttribute("data-guide-label") ?? "",
				ops: usableOps(el.getAttribute("data-agent-ops")?.split(/[\s,]+/u)),
				...(el.hasAttribute("data-agent-risk") ? {risk: el.getAttribute("data-agent-risk") as PageRisk} : {}),
				...(el.getAttribute("data-agent-share") === "value" ? {share: "value"} : {}),
				secret: el.hasAttribute("data-agent-secret"),
			};
		}
		if (!el?.isConnected) return null;
		const role = options.role ?? inferRole(el);
		const secret = options.secret === true || isSecretElement(el, role);
		return {
			id,
			el,
			role,
			label: cleanPageString(options.label, LIMITS.label) || id,
			ops: secret ? [] : usableOps(options.ops),
			// A submit button nobody classified saves something: it asks.
			risk: options.risk === undefined ? (isSubmitLike(el) ? "confirm" : "none") : options.risk === "none" ? "none" : "confirm",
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
			.map((id) => this.element(id))
			.filter((element): element is DeclaredElement => element !== null)
			.sort((a, b) => a.el === b.el ? 0 : a.el.compareDocumentPosition(b.el) & 4 ? -1 : 1);
	}

	/** Shown, and not behind an open modal. */
	isReachable(el: Element, modal: Modal | null = this.modal()): boolean {
		return isShown(el) && isInFront(el, modal);
	}
	private modal(): Modal | null {
		return openModal(this.options.doc, this.options.chatFrame(), this.options.ownUi());
	}

	/** Undefined for a secret one: its state is never read. */
	stateOf(element: DeclaredElement): ElementState | undefined {
		return element.secret ? undefined : {...readState(element.el), ...element.state?.()};
	}

	region(id: string): {options: RegionOptions; el: Element | null} | null {
		const entry = this.registry.regions.get(id);
		return entry ? {options: current(entry.options), el: elementOf(entry.source)} : null;
	}

	rowsOf(options: RegionOptions, limit: number): {rows: DeclaredRow[]; totalRows?: number} {
		if (!options.rows) return {rows: []};
		const answer = options.rows(limit);
		const {rows, totalRows} = "rows" in answer ? answer : {rows: answer as readonly RegionRow[], totalRows: undefined};
		const able = usableOps(Object.keys(options.rowActions ?? {}));
		const seen = new Set<string>();
		const declared: DeclaredRow[] = [];
		for (const row of rows.slice(0, limit)) {
			const key = cleanPageString(row.key, LIMITS.rowKey);
			if (!key || seen.has(key)) continue;
			seen.add(key);
			const risk = row.risk ?? options.rowRisk ?? "none";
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
		const shared = element.share && !element.redacted ? [state?.value ?? null, state?.checked ?? null] : [];
		return JSON.stringify([element.label, element.risk, state?.disabled === true, ...shared]);
	}

	snapshot({region, rows = LIMITS.rows}: {region?: string; rows?: number} = {}): PageSnapshot {
		const {doc} = this.options;
		const place = this.place();
		const prints = new Map<string, string>();
		let cut = false;

		const elements = this.elements().filter((element) => this.isReachable(element.el, place.modal)).map((element) => {
			const state = this.stateOf(element);
			prints.set(element.id, this.fingerprint(element, state));
			const base = {id: element.id, role: element.role, label: element.label, ops: element.ops, risk: element.risk};
			if (!state) return base;
			const flags = {
				...(state.required ? {required: true} : {}),
				...(state.disabled ? {disabled: true} : {}),
				...(state.invalid ? {invalid: true} : {}),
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
		});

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
					listed = this.rowsOf(options, Math.min(rows, LIMITS.rows));
				} catch (error) {
					console.error(`[page-sdk] the rows of "${entry.id}" could not be read`, error);
				}
			}
			for (const row of listed.rows) prints.set(rowTarget(entry.id, row.key), JSON.stringify([row.cells, row.risk]));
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
				...(text ? {text} : {}),
			}];
		});

		const messages = this.messageElements()
			.filter(({el}) => isShown(el) && !isWithin(el, untrusted) && !isWithin(el, this.options.ownUi()))
			.map(({el, role}) => ({role, text: outlineOf(el, (node) => isAttributeRedacted(node) || isWithin(node, redacted) || isWithin(node, untrusted))}))
			.filter((message) => message.text);

		if (elements.length > LIMITS.elements || regions.length > LIMITS.regions || messages.length > LIMITS.messages) cut = true;
		this.count += 1;
		const raw = {
			snapshotId: `s_${this.series}_${this.count}`,
			route: this.route(),
			// Always the real one: a `getRoute` may leave out what tells two screens apart.
			address: addressToken(tabSalt(), doc.location),
			title: this.options.getTitle?.() ?? doc.title,
			dialog: place.dialog,
			truncated: cut,
			elements: elements.slice(0, LIMITS.elements),
			messages,
			regions,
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
		this.remembered.set(snapshot.snapshotId, {place, targets: carried});
		for (const old of this.remembered.keys()) {
			if (this.remembered.size <= REMEMBERED_SNAPSHOTS) break;
			this.remembered.delete(old);
		}
		return snapshot;
	}

	private messageElements(): Array<{el: Element; role: "alert" | "status"}> {
		const roleOf = (el: Element) => el.getAttribute("role") === "status" ? "status" as const : "alert" as const;
		const declared = [...this.registry.messages].flatMap(({source, options}) => {
			const el = elementOf(source);
			return el ? [{el, role: options.role ?? roleOf(el)}] : [];
		});
		if (this.options.messages !== "page") return declared;
		const known = declared.map((entry) => entry.el);
		const found = Array.from(this.options.doc.querySelectorAll(MESSAGE_SELECTOR)).filter((el) => !isWithin(el, known));
		return [...declared, ...found.map((el) => ({el, role: roleOf(el)}))];
	}

	// ── Is it still the page the agent read? ──

	isPlaceStale(snapshotId: string): boolean {
		const seen = this.remembered.get(snapshotId)?.place;
		const now = this.place();
		return !seen || seen.url !== now.url || seen.dialog !== now.dialog || seen.modal?.el !== now.modal?.el;
	}
	isElementStale(snapshotId: string, element: DeclaredElement): boolean {
		return this.remembered.get(snapshotId)?.targets.get(element.id) !== this.fingerprint(element, this.stateOf(element));
	}
	isRowStale(snapshotId: string, region: string, row: DeclaredRow): boolean {
		return this.remembered.get(snapshotId)?.targets.get(rowTarget(region, row.key)) !== JSON.stringify([row.cells, row.risk]);
	}

	// ── For the developer ──

	checkDeclarations(): void {
		for (const {id, options: live} of this.registry.elements.all()) {
			const element = this.element(id);
			if (element) this.checkElement(element, current(live).label, current(live).risk !== undefined, current(live).ops);
		}
		for (const id of this.options.attributeIds) {
			if (this.registry.elements.has(id)) continue;
			const element = this.element(id);
			if (element) this.checkElement(element, element.el.getAttribute("data-guide-label") ?? "", element.el.hasAttribute("data-agent-risk"), usableOps(element.el.getAttribute("data-agent-ops")?.split(/[\s,]+/u)));
		}
		this.options.doc.querySelectorAll(ANY_ATTRIBUTE_SELECTOR).forEach((el) => {
			const id = el.getAttribute("data-guide") ?? "";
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
