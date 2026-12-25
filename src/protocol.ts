/**
 * The page tools protocol (v1): types, limits, and one validator per message. Pure: no DOM, runs in Node.
 *
 * Every message is `{type, v: 1, ...}`. Unknown keys are dropped, strings are cleaned and cut (never refused for
 * their length). In what a page REPORTS, a value of the wrong shape is left out. A REQUEST, which makes something
 * happen, is refused whole when any part of it is malformed. `vectors/protocol.json` holds the shared examples.
 */
export const PAGE_PROTOCOL_VERSION = 1;

export const PAGE_OPS = ["snapshot", "point", "navigate", "fill", "act", "call", "look"] as const;
export type PageOp = (typeof PAGE_OPS)[number];
/** What `act` may ask: typing is `fill`'s. */
export const PAGE_ACT_OPS = ["click", "select", "check", "clear", "focus", "scroll", "open"] as const;
export type PageActOp = (typeof PAGE_ACT_OPS)[number];
export const PAGE_ELEMENT_OPS = ["click", "fill", "select", "check", "clear", "focus", "scroll", "open"] as const;
export type PageElementOp = (typeof PAGE_ELEMENT_OPS)[number];
export const PAGE_ELEMENT_ROLES = [
	"textbox", "spinbutton", "combobox", "checkbox", "radio", "switch", "button", "link", "tab", "menuitem", "group",
] as const;
export type PageElementRole = (typeof PAGE_ELEMENT_ROLES)[number];
export const PAGE_REGION_ROLES = ["table", "list", "form", "region"] as const;
export type PageRegionRole = (typeof PAGE_REGION_ROLES)[number];
/** `unsure`: found on the page by itself, and nothing says what it does. The person is asked the first time. */
export type PageRisk = "none" | "unsure" | "confirm";
/** What a page's own code can say of a thing: it knows. */
export type DeclaredRisk = Exclude<PageRisk, "unsure">;

/** How much may happen without a question: nothing asks; only what saves, sends, deletes or pays; also the first use of the page. */
export const PAGE_ASKS = ["never", "important", "always"] as const;
export type PageAsks = (typeof PAGE_ASKS)[number];

/**
 * The only error codes a page may answer with; anything else reads as `failed`. `failed` says that nothing was done;
 * `unknown_outcome`, that a write started and nobody knows how it ended.
 */
export const PAGE_HOST_ERRORS = [
	"page_unsupported", "unknown_target", "stale_snapshot", "op_not_allowed", "element_hidden", "element_disabled",
	"value_rejected", "secret_field", "user_interrupted", "stopped", "unknown_outcome", "failed",
] as const;
export type PageHostError = (typeof PAGE_HOST_ERRORS)[number];

/** Targets, routes, regions and functions. */
export const PAGE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** `requestId`, `tabId`, `bridgeId`, `snapshotId`, `address`. */
export const PAGE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const PAGE_EVENT_PATTERN = /^[a-z0-9][a-z0-9.-]{0,63}$/;
export const PAGE_PARAM_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]{0,31}$/;
/** The region that asks for one part of a long page. */
export const PAGE_PART_PATTERN = /^page-([1-9]\d?)$/;

export const PAGE_TOOL_LIMITS = Object.freeze({
	/** The page cuts its snapshot to this; the server refuses one over `snapshotHardBytes`. */
	snapshotBytes: 24 * 1024,
	snapshotHardBytes: 32 * 1024,
	capabilitiesBytes: 16 * 1024,
	imageBytes: 2 * 1024 * 1024,
	elements: 150,
	regions: 10,
	rows: 25,
	columns: 20,
	cell: 200,
	label: 120,
	value: 2000,
	options: 50,
	messages: 10,
	message: 300,
	regionText: 4000,
	rowKey: 80,
	route: 200,
	dialog: 80,
	reason: 200,
	routes: 60,
	functions: 20,
	looks: 10,
	events: 40,
	params: 10,
	description: 300,
	fields: 20,
	fillValue: 2000,
	resultValue: 2000,
	pointTitle: 120,
	pointText: 500,
	parts: 40,
	partName: 80,
	/** One part of the page, with what can be used in it. */
	partBytes: 10 * 1024,
	menuBytes: 3 * 1024,
	menuLines: 60,
	lines: 400,
	pieces: 60,
	piece: 1000,
	places: 150,
	place: 200,
	include: 60,
});
const LIMITS = PAGE_TOOL_LIMITS;

export interface PageParam {
	name: string;
	label: string;
	required: boolean;
}
export interface PageCapabilitiesMessage {
	type: "pageCapabilities";
	v: 1;
	tabId: string;
	ops: PageOp[];
	/** The page lets the SDK find what is on it. */
	automatic?: true;
	/** Of the whole app; missing, it is `important`. */
	ask?: PageAsks;
	routes: Array<{id: string; label: string; params: PageParam[]}>;
	functions: Array<{name: string; label: string; description: string; params: PageParam[]; risk: DeclaredRisk}>;
	looks: Array<{id: string; label: string}>;
	events: string[];
}

export type PageRowTarget = {region: string; rowKey: string};
export type PageScalar = string | number | boolean | null;
export type PageParams = Record<string, PageScalar>;
interface RequestBase {
	type: "pageRequest";
	v: 1;
	requestId: string;
	snapshotId?: string;
	/** Asks for what the SDK finds by itself too. Without it only what is declared exists. */
	automatic?: true;
	/** Epoch ms. A request past it is never run. */
	deadlineAt: number;
}
export type PageRequestMessage = RequestBase & (
	/** `include`: ids the answer must hold. `after`: a request that may have loaded this page. */
	| {op: "snapshot"; args: {region?: string; rows?: number; include?: string[]; after?: string}}
	| {op: "point"; target: string; args: {title?: string; text: string}}
	| {op: "navigate"; target: string; args: {params: Record<string, string>}}
	| {op: "fill"; args: {fields: Array<{target: string; value: string}>; confirmed?: true}}
	| {op: "act"; target: string | PageRowTarget; args: {op: PageActOp; value?: string; confirmed?: true}}
	| {op: "call"; target: string; args: {params: PageParams; confirmed?: true}}
	| {op: "look"; target: string; args: Record<string, never>}
);
export type PageRequestOf<O extends PageOp> = Extract<PageRequestMessage, {op: O}>;

export interface PageElementOption {
	value: string;
	label: string;
}
export interface PageSnapshotElement {
	id: string;
	role: PageElementRole;
	label: string;
	/** Found by the SDK: its label is text of the page, not the words of the page's developer. */
	auto?: true;
	/** Where it is: an index in the page's `places`. */
	at?: number;
	/** The same for the same button on other records of this screen. */
	kind?: string;
	/** Where the id alone doesn't say of which record it is: another one once that is another. */
	same?: string;
	/** Only for an element declared `share: "value"`, or found by the SDK. */
	value?: string;
	/** How many characters of `value` are left out at its end. */
	valueMore?: number;
	/** Says that a field holds something, without saying what. */
	filled?: boolean;
	checked?: boolean;
	required?: boolean;
	disabled?: boolean;
	invalid?: boolean;
	/** The menu or part it opens is open. */
	expanded?: boolean;
	/** A link to the screen the person is on. */
	current?: boolean;
	ops: PageElementOp[];
	risk: PageRisk;
	/** What an area around it or a mark on it says; else the whole app's counts. */
	ask?: PageAsks;
	options?: PageElementOption[];
	min?: number;
	max?: number;
}
export interface PageSnapshotRow {
	key: string;
	cells: string[];
	ops: PageElementOp[];
	risk: DeclaredRisk;
}
export interface PageSnapshotRegion {
	id: string;
	role: PageRegionRole;
	label: string;
	columns: string[];
	rows: PageSnapshotRow[];
	totalRows?: number;
	/** Text third parties wrote: never the page's own words. */
	untrusted: boolean;
	/** Of its rows, likewise. */
	ask?: PageAsks;
	/** Only a region declared with `outline`. */
	text?: string;
}
/** Text of the page, or the element or declared region that stands there. */
export type PagePiece = string | {id: string};
export type PageLine = PagePiece[];
/** What the SDK read by itself: one part of the page, in its order. */
export interface PageRead {
	/** Which part this is, from 1. */
	part: number;
	/** What each part is about. */
	parts: string[];
	/** The page goes on after the last part. */
	more: boolean;
	/** The page's menus, in every reading. */
	menu: PageLine[];
	lines: PageLine[];
	/** Where things are, in the page's words; see `at`. */
	places: string[];
}
export interface PageSnapshotMessage {
	role: "alert" | "status";
	text: string;
}
export interface PageSnapshot {
	snapshotId: string;
	route: string;
	/** Stands for the whole address, query and fragment too. Opaque: it is only ever compared. */
	address?: string;
	title: string;
	dialog: string | null;
	truncated: boolean;
	elements: PageSnapshotElement[];
	messages: PageSnapshotMessage[];
	regions: PageSnapshotRegion[];
	page?: PageRead;
}

export interface PageResultMessage {
	type: "pageResult";
	v: 1;
	requestId: string;
	ok: boolean;
	error?: PageHostError;
	reason?: string;
	snapshot?: PageSnapshot;
	/** What a page function returned: text, or JSON as text. */
	value?: string;
	events?: string[];
	route?: string;
	/** Something was used, and no code of the page's says when that is over or whether it worked. */
	untold?: true;
	image?: Blob;
}
export interface PageControlMessage {
	type: "pageControl";
	v: 1;
	active: boolean;
	open?: boolean;
	minimize?: boolean;
	/** The id a card is asking about, for the page to outline; null takes the outline away. */
	mark?: string | null;
}
export interface PageStopMessage {
	type: "pageStop";
	v: 1;
}

// ── Strings ─────────────────────────────────────────────────────────────────────────────────────────────

// Character for character the rules of the chat (widgetEmbedContract.ts) and the server: a tab or line break becomes a
// space, then every control, bidirectional and invisible character goes (the last range holds the tag characters, which
// can spell out a hidden text).
const LINE_CHARACTERS = /[\t\n\r]/g;
const UNSEEN_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb\u{e0000}-\u{e0fff}]/gu;

function visible(value: string): string {
	return value.replace(LINE_CHARACTERS, " ").replace(UNSEEN_CHARACTERS, "");
}

/** Cleaned, trimmed, and cut to `max` UTF-16 units without leaving half a surrogate pair. Null when not a string. */
export function cleanPageString(value: unknown, max: number): string | null {
	if (typeof value !== "string") return null;
	let text = visible(value).trim();
	if (text.length > max) {
		text = text.slice(0, max);
		const last = text.charCodeAt(text.length - 1);
		if (last >= 0xd800 && last <= 0xdbff) text = text.slice(0, -1);
	}
	return text;
}

/** A page path without its query string or fragment; null when nothing is left. */
export function cleanPageRoute(value: unknown): string | null {
	if (typeof value !== "string") return null;
	return cleanPageString(visible(value).trim().split(/[?#]/u)[0], LIMITS.route) || null;
}

function text(value: unknown, max: number): string {
	return cleanPageString(value, max) ?? "";
}

export function utf8Bytes(value: unknown): number {
	return new TextEncoder().encode(JSON.stringify(value)).length;
}

// ── Shapes ──────────────────────────────────────────────────────────────────────────────────────────────

type PlainRecord = Record<string, unknown>;

function plainObject(value: unknown): PlainRecord | null {
	return value !== null && typeof value === "object" && !Array.isArray(value) ? value as PlainRecord : null;
}
function record(value: unknown): PlainRecord {
	return plainObject(value) ?? {};
}
function list(value: unknown, max: number): unknown[] {
	return Array.isArray(value) ? value.slice(0, max) : [];
}
function isId(value: unknown): value is string {
	return typeof value === "string" && PAGE_ID_PATTERN.test(value);
}
function isToken(value: unknown): value is string {
	return typeof value === "string" && PAGE_TOKEN_PATTERN.test(value);
}
function isEventName(value: unknown): value is string {
	return typeof value === "string" && PAGE_EVENT_PATTERN.test(value);
}
/** `constructor`, `toString` and the like match the pattern but are never a parameter's name. */
export function isPageParamName(value: unknown): value is string {
	return typeof value === "string" && PAGE_PARAM_PATTERN.test(value) && !(value in {});
}
function oneOf<T extends string>(values: readonly T[], value: unknown): value is T {
	return typeof value === "string" && (values as readonly string[]).includes(value);
}
function pick<T extends string>(values: readonly T[], value: unknown): T[] {
	return values.filter((entry) => Array.isArray(value) && value.includes(entry));
}
function isMessage(value: unknown, type: string): PlainRecord | null {
	const raw = plainObject(value);
	return raw && raw.type === type && raw.v === PAGE_PROTOCOL_VERSION ? raw : null;
}
/** Anything but a literal "none" (or nothing at all) needs a confirmation: a malformed risk never lowers it. */
function riskOf(value: unknown): DeclaredRisk {
	return value === undefined || value === "none" ? "none" : "confirm";
}
/** Left out when nothing was said. Anything but the three words asks as much as can be: a malformed one never lowers it. */
function asksOf(value: unknown): {ask?: PageAsks} {
	return value === undefined ? {} : {ask: PAGE_ASKS.find((ask) => ask === value) ?? "always"};
}
/** Keeps the first entry of each id. */
function unique<T>(items: Array<T | null>, idOf: (item: T) => string): T[] {
	const seen = new Set<string>();
	return items.filter((item): item is T => {
		if (item === null || seen.has(idOf(item))) return false;
		seen.add(idOf(item));
		return true;
	});
}

// ── Snapshot ────────────────────────────────────────────────────────────────────────────────────────────

function cleanElement(value: unknown): PageSnapshotElement | null {
	const raw = record(value);
	if (!isId(raw.id)) return null;
	const auto = raw.auto === true;
	const kind = isToken(raw.kind) ? raw.kind : null;
	const element: PageSnapshotElement = {
		id: raw.id,
		role: oneOf(PAGE_ELEMENT_ROLES, raw.role) ? raw.role : "group",
		label: text(raw.label, LIMITS.label),
		ops: pick(PAGE_ELEMENT_OPS, raw.ops),
		// A button is allowed for the chat by its kind: one that has none asks every time.
		risk: raw.risk === "unsure" && auto && kind ? "unsure" : riskOf(raw.risk),
		...asksOf(raw.ask),
		...(auto ? {auto: true as const} : {}),
		...(auto && kind ? {kind} : {}),
		...(auto && isToken(raw.same) ? {same: raw.same} : {}),
		...(auto && typeof raw.at === "number" && Number.isInteger(raw.at) && raw.at >= 0 && raw.at < LIMITS.places ? {at: raw.at} : {}),
	};
	if (typeof raw.value === "string") {
		// As long as what a request can type, so that all of it can be read before it is saved. A longer one says how much is missing.
		const whole = cleanPageString(raw.value, Number.MAX_SAFE_INTEGER) ?? "";
		element.value = text(raw.value, LIMITS.value);
		const more = whole.length - element.value.length + (Number.isSafeInteger(raw.valueMore) && (raw.valueMore as number) > 0 ? raw.valueMore as number : 0);
		if (more > 0) element.valueMore = more;
	}
	for (const flag of ["filled", "checked", "required", "disabled", "invalid", "expanded", "current"] as const) {
		const set = raw[flag];
		if (typeof set === "boolean") element[flag] = set;
	}
	for (const bound of ["min", "max"] as const) {
		const limit = raw[bound];
		if (typeof limit === "number" && Number.isFinite(limit)) element[bound] = limit;
	}
	if (Array.isArray(raw.options)) {
		element.options = list(raw.options, LIMITS.options).map((entry) => {
			const option = record(entry);
			return {value: text(option.value, LIMITS.label), label: text(option.label, LIMITS.label)};
		});
	}
	return element;
}

function cleanRow(value: unknown): PageSnapshotRow | null {
	const raw = record(value);
	const key = text(raw.key, LIMITS.rowKey);
	if (!key) return null;
	return {
		key,
		cells: list(raw.cells, LIMITS.columns).map((cell) => text(cell, LIMITS.cell)),
		ops: pick(PAGE_ELEMENT_OPS, raw.ops),
		risk: riskOf(raw.risk),
	};
}

function cleanRegion(value: unknown): PageSnapshotRegion | null {
	const raw = record(value);
	if (!isId(raw.id)) return null;
	const body = text(raw.text, LIMITS.regionText);
	const region: PageSnapshotRegion = {
		id: raw.id,
		role: oneOf(PAGE_REGION_ROLES, raw.role) ? raw.role : "region",
		label: text(raw.label, LIMITS.label),
		columns: list(raw.columns, LIMITS.columns).map((column) => text(column, LIMITS.label)),
		rows: unique(list(raw.rows, LIMITS.rows).map(cleanRow), (row) => row.key),
		// Only a literal false (or nothing) says these are the page's own words.
		untrusted: raw.untrusted !== undefined && raw.untrusted !== false,
		...asksOf(raw.ask),
	};
	if (typeof raw.totalRows === "number" && Number.isInteger(raw.totalRows) && raw.totalRows >= 0) region.totalRows = raw.totalRows;
	if (body) region.text = body;
	return region;
}

/** Lines whose pieces are text, or name something the snapshot really has. */
function cleanLines(value: unknown, max: number, known: ReadonlySet<string>): PageLine[] {
	return list(value, max).map((line) => list(line, LIMITS.pieces).flatMap((piece): PagePiece[] => {
		if (typeof piece === "string") {
			const words = text(piece, LIMITS.piece);
			return words ? [words] : [];
		}
		const {id} = record(piece);
		return isId(id) && known.has(id) ? [{id}] : [];
	})).filter((line) => line.length);
}

function cleanRead(value: unknown, known: ReadonlySet<string>): PageRead | null {
	const raw = plainObject(value);
	if (!raw) return null;
	// By their place in the list, so an empty one stays.
	const names = list(raw.parts, LIMITS.parts).map((name) => text(name, LIMITS.partName));
	const parts = names.length ? names : [""];
	return {
		part: typeof raw.part === "number" && Number.isInteger(raw.part) && raw.part >= 1 && raw.part <= parts.length ? raw.part : 1,
		parts,
		more: raw.more === true,
		menu: cleanLines(raw.menu, LIMITS.menuLines, known),
		lines: cleanLines(raw.lines, LIMITS.lines, known),
		places: list(raw.places, LIMITS.places).map((place) => text(place, LIMITS.place)),
	};
}

/** The words that say where an element the SDK found is; empty when nothing does. */
export function placeOf(snapshot: PageSnapshot, element: PageSnapshotElement): string {
	return element.at === undefined ? "" : snapshot.page?.places[element.at] ?? "";
}

/** Every rule but the byte cap: the page cleans, then cuts with {@link fitPageSnapshot}. */
export function shapePageSnapshot(value: unknown): PageSnapshot | null {
	const raw = record(value);
	const route = cleanPageRoute(raw.route);
	if (!isToken(raw.snapshotId) || !route) return null;
	const elements = unique(list(raw.elements, LIMITS.elements).map(cleanElement), (element) => element.id);
	const regions = unique(list(raw.regions, LIMITS.regions).map(cleanRegion), (region) => region.id);
	const page = cleanRead(raw.page, new Set([...elements, ...regions].map(({id}) => id)));
	return {
		snapshotId: raw.snapshotId,
		route,
		...(isToken(raw.address) ? {address: raw.address} : {}),
		title: text(raw.title, LIMITS.label),
		dialog: text(raw.dialog, LIMITS.dialog) || null,
		truncated: raw.truncated === true,
		elements,
		messages: list(raw.messages, LIMITS.messages).map((entry): PageSnapshotMessage => {
			const message = record(entry);
			return {role: message.role === "status" ? "status" : "alert", text: text(message.text, LIMITS.message)};
		}).filter((message) => message.text),
		regions,
		...(page ? {page} : {}),
	};
}

/** Null when it has no id or route, or is over the hard cap. */
export function sanitizePageSnapshot(value: unknown): PageSnapshot | null {
	const snapshot = shapePageSnapshot(value);
	return snapshot && utf8Bytes(snapshot) <= LIMITS.snapshotHardBytes ? snapshot : null;
}

/**
 * Cuts a snapshot to `max` bytes and says so in `truncated`: rows first (from the longest region), then outlines, then
 * options, then lines the SDK read (with what stands only there), then elements and messages from the end. The page's
 * own controls are what the agent needs most.
 */
export function fitPageSnapshot(snapshot: PageSnapshot, max: number = LIMITS.snapshotBytes): PageSnapshot {
	let size = utf8Bytes(snapshot);
	if (size <= max) return snapshot;
	const fitted: PageSnapshot = {
		...snapshot,
		truncated: true,
		elements: snapshot.elements.map((element) => ({...element})),
		messages: [...snapshot.messages],
		regions: snapshot.regions.map((region) => ({...region, rows: [...region.rows]})),
	};
	// Subtracting what each cut frees keeps this linear; a comma is counted so the estimate is never too low by much.
	const drop = (value: unknown) => {
		size -= utf8Bytes(value) + 1;
	};
	while (size > max) {
		const longest = fitted.regions.reduce<PageSnapshotRegion | null>((best, region) => region.rows.length > (best?.rows.length ?? 0) ? region : best, null);
		if (!longest) break;
		drop(longest.rows.pop());
	}
	for (const region of [...fitted.regions].reverse()) {
		if (size <= max) break;
		if (region.text === undefined) continue;
		drop(region.text);
		delete region.text;
	}
	for (const element of [...fitted.elements].reverse()) {
		if (size <= max) break;
		if (!element.options) continue;
		drop(element.options);
		delete element.options;
	}
	if (fitted.page && size > max) {
		const {page} = fitted;
		const lines = [...page.lines];
		const ids = (some: readonly PageLine[]) => some.flat().flatMap((piece) => typeof piece === "string" ? [] : [piece.id]);
		const inMenu = new Set(ids(page.menu));
		while (size > max && lines.length) {
			const line = lines.pop()!;
			drop(line);
			for (const id of ids([line])) {
				const index = inMenu.has(id) ? -1 : fitted.elements.findIndex((element) => element.id === id && element.auto);
				if (index >= 0) drop(fitted.elements.splice(index, 1)[0]);
			}
		}
		fitted.page = {...page, lines};
	}
	size = utf8Bytes(fitted);
	while (size > max && fitted.elements.length) drop(fitted.elements.pop());
	while (size > max && fitted.messages.length) drop(fitted.messages.pop());
	while (size > max && fitted.regions.length) drop(fitted.regions.pop());
	// The running size is an estimate: an empty array has no comma to free. Measure once more.
	while (utf8Bytes(fitted) > max && fitted.elements.length) fitted.elements.pop();
	if (fitted.page) {
		// Nothing points at what was cut.
		const known = new Set([...fitted.elements, ...fitted.regions].map(({id}) => id));
		fitted.page = {...fitted.page, menu: cleanLines(fitted.page.menu, LIMITS.menuLines, known), lines: cleanLines(fitted.page.lines, LIMITS.lines, known)};
	}
	return fitted;
}

// ── Messages ────────────────────────────────────────────────────────────────────────────────────────────

function cleanParams(value: unknown): PageParam[] {
	return unique(list(value, LIMITS.params).map((entry): PageParam | null => {
		const raw = record(entry);
		return isPageParamName(raw.name) ? {name: raw.name, label: text(raw.label, LIMITS.label), required: raw.required === true} : null;
	}), (param) => param.name);
}

/** Null without a tab, without any op, or when it says too much. */
export function sanitizePageCapabilities(value: unknown): PageCapabilitiesMessage | null {
	const raw = isMessage(value, "pageCapabilities");
	const ops = pick(PAGE_OPS, raw?.ops);
	if (!raw || !isToken(raw.tabId) || !ops.length) return null;
	const message: PageCapabilitiesMessage = {
		type: "pageCapabilities",
		v: 1,
		tabId: raw.tabId,
		ops,
		...(raw.automatic === true ? {automatic: true as const} : {}),
		...asksOf(raw.ask),
		routes: unique(list(raw.routes, LIMITS.routes).map((entry) => {
			const route = record(entry);
			return isId(route.id) ? {id: route.id, label: text(route.label, LIMITS.label), params: cleanParams(route.params)} : null;
		}), (route) => route.id),
		functions: unique(list(raw.functions, LIMITS.functions).map((entry) => {
			const fn = record(entry);
			return isId(fn.name) ? {
				name: fn.name,
				label: text(fn.label, LIMITS.label),
				description: text(fn.description, LIMITS.description),
				params: cleanParams(fn.params),
				risk: riskOf(fn.risk),
			} : null;
		}), (fn) => fn.name),
		looks: unique(list(raw.looks, LIMITS.looks).map((entry) => {
			const look = record(entry);
			return isId(look.id) ? {id: look.id, label: text(look.label, LIMITS.label)} : null;
		}), (look) => look.id),
		events: [...new Set(list(raw.events, LIMITS.events).filter(isEventName))],
	};
	return utf8Bytes(message) <= LIMITS.capabilitiesBytes ? message : null;
}

/** A value to type or choose. Numbers and booleans become their text; anything else is malformed (null). */
function inputValue(value: unknown): string | null {
	if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) return String(value);
	return cleanPageString(value, LIMITS.fillValue);
}

/** Null when any parameter is malformed: a request must not run with a parameter silently missing. */
function requestParams(value: unknown): PageParams | null {
	if (value === undefined) return {};
	const raw = plainObject(value);
	if (!raw) return null;
	const entries = Object.entries(raw);
	if (entries.length > LIMITS.params) return null;
	const params: PageParams = {};
	for (const [name, item] of entries) {
		if (!isPageParamName(name)) return null;
		if (typeof item === "string") params[name] = text(item, LIMITS.fillValue);
		else if (item === null || typeof item === "boolean" || (typeof item === "number" && Number.isFinite(item))) params[name] = item;
		else return null;
	}
	return params;
}

function requestTarget(value: unknown): string | PageRowTarget | null {
	if (isId(value)) return value;
	const raw = record(value);
	const rowKey = text(raw.rowKey, LIMITS.rowKey);
	return isId(raw.region) && rowKey ? {region: raw.region, rowKey} : null;
}

/** A request from the chat; null when any part of it is malformed. */
export function sanitizePageRequest(value: unknown): PageRequestMessage | null {
	const raw = isMessage(value, "pageRequest");
	if (!raw || !isToken(raw.requestId)) return null;
	if (typeof raw.deadlineAt !== "number" || !Number.isSafeInteger(raw.deadlineAt) || raw.deadlineAt <= 0) return null;
	if (raw.snapshotId !== undefined && !isToken(raw.snapshotId)) return null;
	if (raw.args !== undefined && !plainObject(raw.args)) return null;
	const args = record(raw.args);
	const base = {
		type: "pageRequest" as const,
		v: 1 as const,
		requestId: raw.requestId,
		...(raw.snapshotId !== undefined ? {snapshotId: raw.snapshotId} : {}),
		...(raw.automatic === true ? {automatic: true as const} : {}),
		deadlineAt: raw.deadlineAt,
	};
	// Only a literal true is a confirmation.
	const confirmed = args.confirmed === true ? {confirmed: true as const} : {};
	switch (raw.op) {
		case "snapshot": {
			if (args.region !== undefined && !isId(args.region)) return null;
			if (args.rows !== undefined && (typeof args.rows !== "number" || !Number.isInteger(args.rows) || args.rows < 0)) return null;
			if (args.include !== undefined && !(Array.isArray(args.include) && args.include.length <= LIMITS.include && args.include.every(isId))) return null;
			if (args.after !== undefined && !isToken(args.after)) return null;
			return {...base, op: "snapshot", args: {
				...(args.region !== undefined ? {region: args.region} : {}),
				...(args.rows !== undefined ? {rows: Math.min(args.rows, LIMITS.rows)} : {}),
				...(args.include !== undefined ? {include: [...args.include as string[]]} : {}),
				...(args.after !== undefined ? {after: args.after} : {}),
			}};
		}
		case "point": {
			const body = cleanPageString(args.text, LIMITS.pointText);
			if (!isId(raw.target) || !body) return null;
			const title = cleanPageString(args.title, LIMITS.pointTitle);
			return {...base, op: "point", target: raw.target, args: {...(title ? {title} : {}), text: body}};
		}
		case "navigate": {
			const params = requestParams(args.params);
			if (!isId(raw.target) || !params || !Object.values(params).every((item) => typeof item === "string")) return null;
			return {...base, op: "navigate", target: raw.target, args: {params: params as Record<string, string>}};
		}
		case "fill": {
			if (!Array.isArray(args.fields) || !args.fields.length || args.fields.length > LIMITS.fields) return null;
			const fields: Array<{target: string; value: string}> = [];
			for (const entry of args.fields) {
				const field = record(entry);
				const typed = inputValue(field.value);
				if (!isId(field.target) || typed === null) return null;
				fields.push({target: field.target, value: typed});
			}
			return {...base, op: "fill", args: {fields, ...confirmed}};
		}
		case "act": {
			const target = requestTarget(raw.target);
			if (!target || !oneOf(PAGE_ACT_OPS, args.op)) return null;
			const chosen = args.value === undefined ? undefined : inputValue(args.value);
			if (chosen === null) return null;
			return {...base, op: "act", target, args: {op: args.op, ...(chosen !== undefined ? {value: chosen} : {}), ...confirmed}};
		}
		case "call": {
			const params = requestParams(args.params);
			return isId(raw.target) && params ? {...base, op: "call", target: raw.target, args: {params, ...confirmed}} : null;
		}
		case "look":
			return isId(raw.target) ? {...base, op: "look", target: raw.target, args: {}} : null;
		default:
			return null;
	}
}

function cleanImage(value: unknown): Blob | null {
	if (typeof Blob === "undefined" || !(value instanceof Blob)) return null;
	return ["image/png", "image/jpeg", "image/webp"].includes(value.type) && value.size > 0 && value.size <= LIMITS.imageBytes ? value : null;
}

/** A page function's answer as text: a string as it is, anything else as JSON. */
function resultText(value: unknown): string | null {
	if (value === undefined) return null;
	try {
		return cleanPageString(typeof value === "string" ? value : JSON.stringify(value), LIMITS.resultValue);
	} catch {
		return null;
	}
}

export function sanitizePageResult(value: unknown): PageResultMessage | null {
	const raw = isMessage(value, "pageResult");
	if (!raw || !isToken(raw.requestId) || typeof raw.ok !== "boolean") return null;
	const result: PageResultMessage = {type: "pageResult", v: 1, requestId: raw.requestId, ok: raw.ok};
	if (!raw.ok) {
		result.error = oneOf(PAGE_HOST_ERRORS, raw.error) ? raw.error : "failed";
		const reason = text(raw.reason, LIMITS.reason);
		if (reason) result.reason = reason;
	}
	const snapshot = raw.snapshot === undefined ? null : sanitizePageSnapshot(raw.snapshot);
	if (snapshot) result.snapshot = snapshot;
	const returned = resultText(raw.value);
	if (returned !== null) result.value = returned;
	if (Array.isArray(raw.events)) result.events = [...new Set(list(raw.events, LIMITS.events).filter(isEventName))];
	const route = cleanPageRoute(raw.route);
	if (route) result.route = route;
	if (raw.untold === true) result.untold = true;
	const image = cleanImage(raw.image);
	if (image) result.image = image;
	return result;
}

export function sanitizePageControl(value: unknown): PageControlMessage | null {
	const raw = isMessage(value, "pageControl");
	if (!raw || typeof raw.active !== "boolean") return null;
	return {
		type: "pageControl",
		v: 1,
		active: raw.active,
		...(typeof raw.open === "boolean" ? {open: raw.open} : {}),
		...(typeof raw.minimize === "boolean" ? {minimize: raw.minimize} : {}),
		...(raw.mark === null || isId(raw.mark) ? {mark: raw.mark} : {}),
	};
}

export function sanitizePageStop(value: unknown): PageStopMessage | null {
	return isMessage(value, "pageStop") ? {type: "pageStop", v: 1} : null;
}

// ── Builders: the validators, so what is sent is always what the other side would accept ────────────────

type Body<T> = Omit<T, "type" | "v">;

export function pageCapabilitiesMessage(body: Body<PageCapabilitiesMessage>): PageCapabilitiesMessage | null {
	return sanitizePageCapabilities({...body, type: "pageCapabilities", v: 1});
}
export function pageRequestMessage(body: {requestId: string; op: PageOp; target?: string | PageRowTarget; args?: object; snapshotId?: string; automatic?: true; deadlineAt: number}): PageRequestMessage | null {
	return sanitizePageRequest({...body, type: "pageRequest", v: 1});
}
export function pageResultMessage(body: Omit<Body<PageResultMessage>, "value"> & {value?: unknown}): PageResultMessage | null {
	return sanitizePageResult({...body, type: "pageResult", v: 1});
}
export function pageControlMessage(body: Body<PageControlMessage>): PageControlMessage {
	return {type: "pageControl", v: 1, active: body.active, ...(body.open !== undefined ? {open: body.open} : {}), ...(body.minimize !== undefined ? {minimize: body.minimize} : {}), ...(body.mark !== undefined ? {mark: body.mark} : {})};
}
export function pageStopMessage(): PageStopMessage {
	return {type: "pageStop", v: 1};
}
