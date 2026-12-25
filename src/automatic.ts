/**
 * Automatic mode: reads what the page shows, in its order, and finds what can be used on it. It changes nothing on the page.
 */
import {sha256} from "./address.js";
import {childrenOf, drawnChildrenOf, inferRole, isFieldRole, isOutOfSight, isSecretElement, isShown, isShownHere, isTag, popupsInFront, type Modal} from "./dom.js";
import {drawingTitle, flowOf, isWithheld, Namer, nameOf, oneSpace, wordsIn, type Name} from "./names.js";
import {all, attr, bodyOf, boxOf, contains, first, has, is, nearest, nodesIn, parentOf, styleOf, tagOf, textOf, typeOf, upFrom, viewOf} from "./nodes.js";
import {Holdings, Sum, withoutCounts, type Clocks, type Feeds} from "./holdings.js";
import {Leases} from "./leases.js";
import type {Openers} from "./openers.js";
import {PAGE_ID_PATTERN, PAGE_TOOL_LIMITS as LIMITS, utf8Bytes, type PageElementRole} from "./protocol.js";
import {hideBoxed, hideSecrets, isSecretName} from "./secretText.js";
import {GROUP_NAMES, headOf, isTyped, PARTS, RECORDS, sentence, Teller} from "./teller.js";

/** Something on the page that can be used. */
export interface Found {
	id: string;
	/** What is pressed, and outlined. */
	el: Element;
	/** What holds its state: another one when a label stands for a box that is not drawn. */
	of: Element;
	role: PageElementRole;
	/** Its name, as the page says it; empty when nothing does. */
	label: string;
	/** Only its icon names it. */
	icon: boolean;
	/** All that anything on the page says of it, its name or not. */
	said: string;
	/** A whole card or row that can be pressed: its words are what it shows. */
	area: boolean;
	secret: boolean;
	/** Where it is, in the page's words. */
	place: string;
	/** The same button in the other rows of its list has the same. */
	kind: string;
	/** Another one is the same in all that the page holds: only the very element that was read is it. */
	twin: boolean;
	/** The row, entry or card it is in. */
	record: Element | null;
	/** All that tells it from others, as numbers. Of a field that is more than its id says, and is compared before it is used. */
	strict: string;
	/** Of a field, the part of that which stays while its form is filled in. */
	steady: string;
	/** Of what can do harm, the place a card shows, without clocks: a yes is for what stood there, a sum or a name. */
	shows: string;
	/** Of a row's button, how often something was pressed or chosen outside its list. */
	elsewhere: string;
	/** What a card is asked about where the id says less than that: the same as long as it is of the same record, and shows the same. */
	same: string;
	/** It only opens what its address says. */
	leads: boolean;
	/** The part of the page it is in, and the heading it stands under. */
	section: string;
	/** The page's own title above it: whose page this is, where a card further down has a heading too. */
	title: string;
}
/** Text, something found, or the id of what the host's code declared there. */
export type Piece = string | Found | {declared: string};
export interface Line {
	pieces: Piece[];
	/** Where it is on the page, to know what is on screen. */
	el: Element;
	heading: boolean;
	/** The column names of the table it is a row of. */
	columns?: Line;
}
export interface Reading {
	menu: Line[];
	lines: Line[];
	found: Map<string, Found>;
	/** The page goes on: it was too long to read whole. */
	more: boolean;
}

export interface FinderOptions {
	doc: Document;
	/** Random and of this tab alone. */
	salt: () => string;
	route: () => string;
	modal: () => Modal | null;
	/** Private, or not the page's own. Asked of every element on the way down. */
	skip: (el: Element) => boolean;
	/** What the host's code declared of an element: its id, and whether what is inside it is still to be read. */
	declared: (el: Element) => {id: string; open: boolean} | null;
	/** An id the host's code uses. */
	taken: (id: string) => boolean;
	/** The chat, its panel and the SDK's own. */
	foreign: (el: Element) => boolean;
	openers: Openers;
	clocks: Clocks;
	feeds: Feeds;
}

/**
 * How much of a page is read: so much that no page made for people is cut, and the same on a slow computer as on a fast one, for
 * its parts to stay the same from one reading to the next. The time is only there for a page nobody thought of.
 */
const MAX_NODES = 40_000;
const MAX_MS = 1500;
/** Of a longer list only the entries around the screen are read. */
const LONG_LIST = 400;
const LIST_BEFORE = 100;
/** The words of an element that are kept to tell what is in it by. */
const KEPT_WORDS = 2000;
const HELD_WORDS = 80;
/** What may share a line, side by side on the page. */
const ROW_LINES = 8;
const ROW_WORDS = 200;
/** What one thing to use weighs in a snapshot, near enough. */
const FOUND_WEIGHT = 110;

const NEVER = new Set(["script", "style", "template", "noscript", "head", "link", "meta", "object", "embed", "canvas", "audio", "video", "datalist", "option", "optgroup"]);
const CELLS = "td, th, [role=\"cell\"], [role=\"gridcell\"], [role=\"columnheader\"], [role=\"rowheader\"]";
const ROWS = "tr, [role=\"row\"]";
const TABLES = "table, [role=\"table\"], [role=\"grid\"], [role=\"treegrid\"]";
const MENUS = "nav, [role=\"navigation\"]";
/** More than one thing to say: a card, a row. */
const BLOCKS = "a[href], button, input, select, textarea, div, p, td, th, li, h1, h2, h3, h4, h5, h6, [role=\"button\"], [role=\"link\"]";
const INNER_CONTROLS = "a[href], button, input, select, textarea, [role=\"button\"], [role=\"link\"], [role=\"checkbox\"], [role=\"switch\"], [role=\"menuitem\"]";
/** Roles that are used by pressing or typing, whatever the tag. */
const CONTROL_ROLES = new Set([
	"button", "link", "tab", "menuitem", "menuitemcheckbox", "menuitemradio", "option", "switch", "checkbox", "radio", "combobox", "textbox", "searchbox", "spinbutton", "slider",
]);

const ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
/** 8 characters, 40 bits. */
function shortHash(text: string): string {
	let bits = 0;
	let value = 0;
	let out = "";
	for (const byte of sha256(text)) {
		value = (value << 8) | byte;
		for (bits += 8; bits >= 5 && out.length < 8; bits -= 5) out += ALPHABET[(value >>> (bits - 5)) & 31];
		if (out.length === 8) break;
		value &= 255;
	}
	return out;
}

/**
 * Something a frame says: the page's text; the name of a link or a tick, which often is all that names a record; what a field
 * holds; what another thing to use is called; or the id of something declared, which only we read.
 */
export interface Word {
	text: string;
	/** `folded`: all that a part holds that can be folded, as a number. Never shown. */
	kind: "text" | "name" | "held" | "tool" | "id" | "folded";
	/** Whose name or value it is. */
	of: Found | null;
	/** In how many rows and entries it stands. */
	depth: number;
	/** It says how time goes by, or stands in a part that people fold and open: the same thing says another at the next look. */
	passing?: boolean;
	/** It stands in a feed that this element holds. */
	aside?: boolean;
}
/** A name somebody gave a thing, and not a sentence: ids stand outside the quotes the page's own words are read in. */
function isMark(id: string): boolean {
	return PAGE_ID_PATTERN.test(id) && id.length <= 48 && id.split("-").length <= 6;
}

/** What this is when pressing or typing is how it is used; null for text. */
export function controlRole(el: Element): PageElementRole | null {
	const role = attr(el, "role")?.trim().split(/\s+/u)[0] ?? "";
	if (isTag(el, "input")) return el.type === "hidden" ? null : inferRole(el);
	if (isTag(el, "a")) return has(el, "href") || CONTROL_ROLES.has(role) ? inferRole(el) : null;
	if (["button", "select", "textarea", "summary"].includes(tagOf(el))) return inferRole(el);
	if (CONTROL_ROLES.has(role)) {
		if (role === "option" || role === "menuitemradio") return "menuitem";
		if (role === "menuitemcheckbox") return "checkbox";
		if (role === "slider") return "spinbutton";
		// Only the frame of the field that is really typed in.
		if (role === "combobox" && first(el, "input, textarea")) return null;
		return inferRole(el);
	}
	const editable = attr(el, "contenteditable");
	return editable !== null && editable !== "false" ? "textbox" : null;
}

/** What people see in a field, but for a private choice. */
function valueShown(el: Element, skip: (el: Element) => boolean): string {
	if (isTag(el, "select")) return Array.from(el.selectedOptions).filter((option) => !isWithheld(option, skip)).map((option) => option.label).join(", ");
	if (isTag(el, "textarea")) return el.value;
	return isTag(el, "input") && !["checkbox", "radio", "submit", "button", "reset", "image"].includes(el.type) ? el.value : "";
}

/** Drawn as dots, without being a password field to the browser. */
function isMasked(el: Element): boolean {
	const drawn = styleOf(el)?.getPropertyValue("-webkit-text-security") ?? "";
	return drawn !== "" && drawn !== "none";
}

/** What was read inside one element, until it is left. */
interface Frame {
	/** Its own words and those inside it; `\n` between what stands apart. */
	said: Word[];
	/** How long they are. */
	size: number;
	/** The name somebody gave this part of the page. */
	name: string;
	row: boolean;
	/** Whether there is something to use in it. */
	holds: boolean;
}

export class Finder {
	private lines: Line[] = [];
	private menu: Line[] = [];
	private menuRoom = 0;
	private inMenu = false;
	/** The line being written: what it holds, and the words not yet in it. */
	private pieces: Piece[] = [];
	private text = "";
	private all: Found[] = [];
	private frames: Frame[] = [];
	/** In how many rows and entries the walk is. */
	private depth = 0;
	private said = new Map<Element, readonly Word[]>();
	private named = new Set<Element>();
	private readonly leases = new Leases();
	private heading = "";
	private title = "";
	private columns: Line | undefined;
	/** Above 0, words are left out: they are the name of something that says them itself. */
	private muted = 0;
	private namer: Namer;
	private cleaned = new Map<string, string>();
	private nodes = 0;
	private endsAt = 0;
	private more = false;
	/** In how many parts it is that can be folded, their titles aside. */
	private folds = 0;
	private asked: Element | null = null;
	private holdings!: Holdings;

	constructor(private readonly options: FinderOptions) {
		this.namer = new Namer(options.skip);
	}

	private start(): void {
		Object.assign(this, {
			lines: [], menu: [], menuRoom: LIMITS.menuBytes, inMenu: false, pieces: [], text: "", all: [], frames: [], heading: "", title: "", columns: undefined,
			muted: 0, said: new Map(), named: new Set(), namer: new Namer(this.options.skip), cleaned: new Map(), nodes: 0, endsAt: performance.now() + MAX_MS, more: false, depth: 0, folds: 0, asked: null,
			holdings: new Holdings(this.options.foreign, this.options.clocks, this.options.feeds, this.options.skip),
		});
	}

	/** What a reading says is written in a record, without what is private, hidden, or given otherwise by the page's code. */
	written(record: Element): string {
		const {skip, declared} = this.options;
		if (!isShown(record) || [...upFrom(record)].some((box) => skip(box) || declared(box)?.open === false || !isShownHere(box) || styleOf(box)?.opacity === "0")) return "";
		this.start();
		this.asked = record;
		this.enter(record);
		const said = this.said.get(record) ?? [];
		return this.clean(sentence(said, ({kind}) => kind === "text" || kind === "name" || kind === "held") || sentence(said, ({kind}) => kind === "tool"), is(record, ROWS));
	}

	read(): Reading {
		this.start();
		const {doc, skip} = this.options;
		const modal = this.options.modal();
		for (const root of modal ? [modal.el, ...popupsInFront(doc, modal)] : [bodyOf(doc)]) {
			if (!isShown(root)) continue;
			// A dialog can stand in a private part. The person sees it, so the agent has to know why there is nothing else.
			if (isWithheld(root, skip)) this.lines.push({pieces: ["(a private window is open)"], el: root, heading: false});
			else {
				this.depth = [...upFrom(root)].slice(1).filter((el) => is(el, RECORDS)).length;
				this.enter(root);
			}
			this.endLine(root);
		}
		const found = this.identify();
		return {menu: this.menu, lines: this.lines, found, more: this.more};
	}

	// ── The walk ──

	private over(): boolean {
		this.nodes += 1;
		if (this.nodes > MAX_NODES || (this.nodes % 256 === 0 && performance.now() > this.endsAt)) this.more = true;
		return this.more;
	}

	private visit(node: Node): void {
		if (this.over()) return;
		if (typeOf(node) === 3) {
			const text = node.nodeValue ?? "";
			this.say(text, /\d/u.test(text) && this.holdings.isClock(node));
			return;
		}
		if (typeOf(node) !== 1) return;
		const el = node as Element;
		if (NEVER.has(tagOf(el)) || this.options.skip(el)) return;
		if (isTag(el, "slot")) {
			childrenOf(el).forEach((child) => this.visit(child));
			return;
		}
		if (tagOf(el) === "br") {
			this.endLine(el);
			return;
		}
		if (!isShownHere(el)) return;

		const declared = this.options.declared(el);
		if (declared) this.stand(el, {declared: declared.id});
		if (declared && !declared.open) return;
		if (attr(el, "aria-busy") === "true") {
			this.note(el, "(still loading)");
			return;
		}
		if (tagOf(el) === "iframe") {
			const title = oneSpace(attr(el, "title") ?? "");
			this.note(el, `(another page${title ? `: ${title}` : ""})`);
			return;
		}
		if (isTag(el, "img")) {
			if (el.alt.trim()) this.say(` (picture: ${el.alt}) `);
			return;
		}
		if (tagOf(el) === "svg") {
			this.drawing(el);
			return;
		}
		const style = styleOf(el);
		if (!style || isOutOfSight(el, style)) return;
		if (!declared && this.control(el)) return;
		// What nobody can see says nothing. (A transparent box laid over a drawn one is still what is pressed: that was above.)
		if (style.opacity === "0") return;
		const hand = !declared && !this.muted && style.cursor === "pointer" && this.isHandsOwn(el);
		if (hand && !first(el, BLOCKS) && this.add(el, el, "button")) return;
		this.enter(el, hand);
	}

	/** Whether the hand over it is its own doing. It is all that says that something without a role of its own can be pressed. */
	private isHandsOwn(el: Element): boolean {
		const parent = parentOf(el);
		return !isTag(el, "label") && !nearest(el, "label") && parent !== null && viewOf(el)?.getComputedStyle(parent).cursor !== "pointer";
	}

	/** A chart's name and the words on it: its values are only there when the page writes them. */
	private drawing(el: Element): void {
		const name = this.namer.given(el) || drawingTitle(el);
		const words = all(el, "text").filter((node) => !isWithheld(node, this.options.skip) && isShown(node))
			.map((node) => oneSpace(nodesIn(node).map((part) => typeOf(part) === 1 && isWithheld(part as Element, this.options.skip) ? "" : textOf(part)).join(""))).filter(Boolean);
		if (name || words.length) this.note(el, oneSpace(`${name ? `(picture: ${name}) ` : ""}${words.join(" · ")}`));
	}

	/** `hand`: the whole of it can be pressed, and there is more in it than a name. */
	private enter(el: Element, hand = false): void {
		const heading = /^h[1-6]$/u.test(tagOf(el)) || attr(el, "role") === "heading";
		const cell = is(el, CELLS);
		const flow = heading || cell ? "block" : flowOf(el);
		const part = is(el, PARTS);
		const table = is(el, TABLES);
		const menu = !this.inMenu && is(el, MENUS);
		const before = {heading: this.heading, columns: this.columns};

		const record = is(el, RECORDS);
		const frame: Frame = {said: [], size: 0, name: part ? hideSecrets(this.namer.given(el)).slice(0, LIMITS.place) : "", row: is(el, ROWS), holds: false};
		if (record) this.depth += 1;
		if (flow === "block") this.endLine(el);
		else if (flow === "beside") this.say(" ");
		this.frames.push(frame);
		// A menu is the same on every screen, whatever heading it comes after.
		if (frame.name || menu) this.heading = "";
		if (table) this.columns = undefined;
		if (menu) this.inMenu = true;
		// A record called something that only a screen reader says.
		const called = record ? this.namer.given(el) : "";
		if (called) this.hold([{text: called, kind: "name", of: null, depth: this.depth}]);
		const start = this.lines.length;
		const label = isTag(el, "label") && this.isNameOnly(el);
		if (label) this.muted += 1;

		if (isTag(el, "details")) this.frames.at(-1)!.said.push({text: this.holdings.of(el).read.toString(), kind: "folded", of: null, depth: this.depth});
		const folds = isTag(el, "details") ? 1 : isTag(el, "summary") && this.folds ? -1 : 0;
		this.folds += folds;
		this.children(el);
		this.folds -= folds;

		if (label) this.muted -= 1;
		if (flow === "block") this.endLine(el);
		else if (flow === "beside") this.say(" ");
		if (heading) this.asHeading(start, tagOf(el) === "h1" || attr(el, "aria-level") === "1");
		else if (is(el, ROWS)) this.asRow(el, start);
		else if (cell) this.asCell(el, start);
		else if (tagOf(el) === "li" || attr(el, "role") === "listitem") this.asEntry(start);
		else if (flow === "block" && this.isSideBySide(el, start)) {
			this.join(start, "|");
			const line = this.lines[start];
			if (line) line.pieces = line.pieces.map((piece) => typeof piece === "string" ? hideBoxed(piece) : piece);
		}
		if (hand && this.lines[start]) {
			const label = headOf(this.clean(sentence(frame.said, ({kind}) => kind === "text" || kind === "name")));
			const one = this.found(el, el, "button", {text: label, icon: false, said: label}, true);
			this.lines[start].pieces.push(one);
			frame.holds = true;
		}
		this.leave(el, frame, flow !== "inline");
		if (record) this.depth -= 1;
		if (part || record) this.heading = before.heading;
		if (table) this.columns = before.columns;
		if (menu) {
			this.inMenu = false;
			this.asMenu(start);
		}
	}

	/** An entry of a feed says nothing of where the things beside that feed are: no card shows it for them, and none is compared by it. */
	private visitIn(box: Element, node: Node): void {
		const frame = this.frames.at(-1);
		const start = frame?.said.length ?? 0;
		this.visit(node);
		if (frame && typeOf(node) === 1 && this.options.feeds.passes(box, node as Element)) {
			for (let i = start; i < frame.said.length; i += 1) frame.said[i] = {...frame.said[i]!, aside: true};
			// What comes next is not added to its last word.
			frame.said.push(this.newText(""));
		}
	}
	private children(el: Element): void {
		const nodes = drawnChildrenOf(el);
		const entries = nodes.length > LONG_LIST ? nodes.filter((node): node is Element => typeOf(node) === 1) : [];
		if (entries.length <= LONG_LIST) {
			nodes.forEach((child) => this.visitIn(el, child));
			return;
		}
		// Entries follow each other down the page, so the first one on screen is found by halving.
		let [low, high] = [0, entries.length];
		while (low < high) {
			const middle = (low + high) >> 1;
			if (entries[middle]!.getBoundingClientRect().bottom <= 0) low = middle + 1;
			else high = middle;
		}
		const from = Math.max(0, Math.min(low - LIST_BEFORE, entries.length - LONG_LIST));
		if (from) this.note(el, `(… ${from} more above)`);
		entries.slice(from, from + LONG_LIST).forEach((child) => this.visitIn(el, child));
		if (from + LONG_LIST < entries.length) this.note(el, `(… ${entries.length - from - LONG_LIST} more below)`);
	}

	/** Keeps the words of what holds something to use, or names something, and hands them on to what is around it. */
	private leave(el: Element, {said, size, name, holds}: Frame, apart: boolean): void {
		this.frames.pop();
		if (holds || el === this.asked || is(el, GROUP_NAMES)) this.said.set(el, said);
		if (name) this.named.add(el);
		const above = this.frames.at(-1);
		if (!above) return;
		above.holds ||= holds;
		if (above.size >= KEPT_WORDS) return;
		const between = apart ? "\n" : "";
		above.said.push(this.newText(between));
		for (const word of said) above.said.push(word);
		// What is said next is not added to a word of this frame's.
		above.said.push(this.newText(between));
		above.size += size;
	}
	private newText(text: string): Word {
		return {text, kind: "text", of: null, depth: this.depth};
	}

	// ── Lines ──

	private say(text: string, clock = false): void {
		if (this.muted) return;
		const plain = text.replace(/\s+/gu, " ");
		this.text += plain;
		const frame = this.frames.at(-1);
		if (!frame || frame.size >= KEPT_WORDS) return;
		const last = frame.said.at(-1);
		const passing = clock || this.folds > 0;
		if (last?.kind === "text" && !last.passing === !passing) last.text += plain;
		else frame.said.push(passing ? {...this.newText(plain), passing} : this.newText(plain));
		frame.size += plain.length;
	}
	/** The SDK's own words, on a line of their own. They say nothing about where something is. */
	private note(el: Element, words: string): void {
		this.endLine(el);
		if (!this.muted) this.pieces.push(hideSecrets(words).slice(0, LIMITS.piece));
		this.endLine(el);
	}
	private put(piece: Exclude<Piece, string>): void {
		this.endText();
		this.pieces.push(piece);
		this.hold(this.wordsOf(piece));
	}
	/** What something in a line says of where the things around it are. */
	private wordsOf(piece: Exclude<Piece, string>): Word[] {
		const {depth} = this;
		if ("declared" in piece) return [{text: piece.declared, kind: "id", of: null, depth}];
		const names = piece.role === "link" || piece.role === "checkbox" || piece.role === "radio" || piece.role === "switch";
		const held = piece.secret ? "" : hideSecrets(valueShown(piece.of, this.options.skip)).slice(0, HELD_WORDS);
		return [{text: piece.label, kind: names ? "name" : "tool", of: piece, depth}, ...(held ? [{text: held, kind: "held", of: piece, depth} as const] : [])];
	}
	/** Words that say where something is, and are not in its line. */
	private hold(words: readonly Word[]): void {
		const frame = this.frames.at(-1);
		for (const word of words) {
			frame?.said.push(this.folds ? {...word, passing: true} : word);
			if (frame) frame.size += word.text.length;
		}
	}
	/** Something in its line, or on one of its own where the page draws it so. */
	private stand(el: Element, piece: Exclude<Piece, string>): void {
		const block = flowOf(el) === "block";
		if (block) this.endLine(el);
		this.put(piece);
		if (block) this.endLine(el);
	}
	private endText(): void {
		const words = hideSecrets(oneSpace(this.text));
		this.text = "";
		if (words) this.pieces.push(words);
	}
	private endLine(el: Element): void {
		this.endText();
		const {pieces} = this;
		this.pieces = [];
		for (const some of piecesPerLine(pieces)) this.lines.push({pieces: some, el, heading: false});
	}

	/** The lines from `start` as one, with `mark` between them. */
	private join(start: number, mark: string): void {
		const some = this.lines.splice(start);
		if (!some.length) return;
		const joined: Piece[] = [];
		const add = (piece: Piece) => {
			const last = joined.at(-1);
			if (typeof piece === "string" && typeof last === "string" && last.length + piece.length < LIMITS.piece) joined[joined.length - 1] = `${last} ${piece}`;
			else joined.push(piece);
		};
		some.forEach((line, i) => {
			if (i && mark) add(mark);
			line.pieces.forEach(add);
		});
		this.lines.push({...some[0]!, pieces: joined.slice(0, LIMITS.pieces)});
	}
	/** An empty cell keeps its place: without it the next ones would stand under the wrong column. */
	private asCell(el: Element, start: number): void {
		if (this.lines.length > start) this.join(start, "·");
		else if (this.frames.some((frame) => frame.row)) this.lines.push({pieces: [], el, heading: false});
	}
	private asHeading(start: number, isTitle: boolean): void {
		this.join(start, "");
		const line = this.lines[start];
		const words = line?.pieces.filter((piece) => typeof piece === "string").join(" ");
		if (!line || !words) return;
		this.heading = words.slice(0, LIMITS.place);
		if (isTitle) this.title = this.heading;
		line.heading = true;
		const [first, ...rest] = line.pieces;
		line.pieces = typeof first === "string" ? [`# ${first}`, ...rest] : ["#", ...line.pieces];
	}
	private asEntry(start: number): void {
		const [first, ...rest] = this.lines[start]?.pieces ?? [];
		if (first === undefined) return;
		this.lines[start]!.pieces = typeof first === "string" ? [`- ${first}`, ...rest] : ["-", first, ...rest];
	}
	private asRow(el: Element, start: number): void {
		const cells = Array.from(el.children);
		while (this.lines.length > start && !this.lines.at(-1)!.pieces.length) this.lines.pop();
		this.join(start, "|");
		const line = this.lines[start];
		if (!line) return;
		if (cells.length && cells.every((cell) => tagOf(cell) === "th" || attr(cell, "role") === "columnheader")) this.columns = line;
		else if (this.columns) line.columns = this.columns;
	}
	/** Whether what was read since `start` stands side by side: a card's name, its number and its buttons. */
	private isSideBySide(el: Element, start: number): boolean {
		const some = this.lines.slice(start);
		if (some.length < 2 || some.length > ROW_LINES || some.some((line) => line.heading)) return false;
		const style = styleOf(el);
		if (!style || !(style.display === "grid" || (style.display === "flex" && !style.flexDirection.startsWith("column")))) return false;
		return weightOf(some, 10) <= ROW_WORDS;
	}
	/** A menu is in every reading, so it leaves the page's own text. One too long for that stays there. */
	private asMenu(start: number): void {
		const some = this.lines.slice(start);
		const weight = weightOf(some, FOUND_WEIGHT);
		if (weight > this.menuRoom || this.menu.length + some.length > LIMITS.menuLines) return;
		this.menuRoom -= weight;
		this.menu.push(...some);
		this.lines.length = start;
	}

	// ── What can be used ──

	/** Whether a label only says the name of a field that is read too: then its words are the field's. */
	private isNameOnly(label: HTMLLabelElement): boolean {
		const {control} = label;
		return control !== null && controlRole(control) !== null && !isWithheld(control, this.options.skip)
			&& oneSpace(textOf(label)).length <= LIMITS.label && !has(control, "aria-label") && !has(control, "aria-labelledby");
	}

	/** Whether `el` is one, which is then in its line. */
	private control(el: Element): boolean {
		const stands = (isTag(el, "label") && this.hiddenBox(el)) || el;
		const role = controlRole(stands);
		return role !== null && this.add(el, stands, role);
	}

	/** The tick or choice that is not drawn, and whose label people press instead. Of nothing else: a label for a hidden button would press that. */
	private hiddenBox(label: HTMLLabelElement): Element | null {
		const {control} = label;
		if (!control || !isTag(control, "input") || (control.type !== "checkbox" && control.type !== "radio") || isWithheld(control, this.options.skip)) return null;
		const style = styleOf(control);
		return isShown(control) && !(style && isOutOfSight(control, style)) ? null : control;
	}

	private found(el: Element, of: Element, role: PageElementRole, {text: label, icon, said}: Name, area = false): Found {
		const one: Found = {
			id: "", el, of, role, label: label.slice(0, LIMITS.label), icon, said, area, secret: isSecretElement(of, role) || [...upFrom(el)].some((node) => has(node, "data-agent-secret"))
				|| ((role === "textbox" || role === "spinbutton") && (isMasked(of) || isSecretName(label, attr(of, "name") ?? "", of.id, attr(of, "placeholder") ?? ""))),
			place: "", kind: "", twin: false, record: null, strict: "", steady: "", shows: "", elsewhere: "", same: "", leads: false,
			title: this.title,
			section: [...new Set([[...this.frames].reverse().find((frame) => frame.name)?.name, this.heading])].filter(Boolean).join(" · "),
		};
		this.all.push(one);
		return one;
	}
	private add(el: Element, stands: Element, role: PageElementRole): true {
		const {skip} = this.options;
		const field = isFieldRole(role);
		const before = field ? this.wordsBefore(el) : "";
		const name = nameOf(stands, role, this.namer, skip, before);
		const {text} = name;
		const one = this.found(el, stands, role, name);
		this.stand(el, one);
		const frame = this.frames.at(-1);
		if (frame) frame.holds = true;
		if (field || stands !== el) return true;
		// A whole card can be one link: what its name leaves out, and what else can be used in it, is read as well.
		const long = text.length > LIMITS.label;
		if (!long && !first(el, INNER_CONTROLS)) return true;
		if (!long) this.muted += 1;
		this.children(el);
		if (!long) this.muted -= 1;
		return true;
	}

	/** The words right in front of a field: on its line, or alone on the one above and near it. */
	private wordsBefore(el: Element): string {
		const here = oneSpace(this.text);
		if (here) return here.length <= LIMITS.label ? here : "";
		if (this.pieces.length) return "";
		const above = this.lines.at(-1);
		const [words, ...rest] = above?.pieces ?? [];
		if (!above || above.heading || rest.length || typeof words !== "string" || words.length > LIMITS.partName) return "";
		let box: Element | null = el;
		for (let up = 0; up < 3; up += 1) {
			box = box && parentOf(box);
			if (box && contains(box, above.el)) return words;
		}
		return "";
	}

	// ── Ids ──

	/** What makes an id safe is said at {@link Teller}. Nothing is looked up by an element kept from before. */
	private identify(): Map<string, Found> {
		const {salt, route, taken, doc, openers} = this.options;
		const secret = salt();
		// On another record's page a button is asked about again; in a list one yes holds for every entry.
		const screen = route();
		const marks = new Map<string, number>();
		for (const el of all(doc, "[data-guide]")) {
			if (isShown(el)) marks.set(attr(el, "data-guide")!, (marks.get(attr(el, "data-guide")!) ?? 0) + 1);
		}
		const kinds = new Map<string, string>();
		const kindOf = (one: Found) => {
			const same = JSON.stringify([one.role, one.label, withoutCounts(one.section), one.record !== null, screen]);
			let kind = kinds.get(same);
			if (!kind) kinds.set(same, kind = `b_${shortHash(`${secret}\n${same}`)}`);
			return kind;
		};
		const teller = new Teller({holdings: this.holdings, openers, said: this.said, named: this.named});
		const found = new Map<string, Found>();
		for (const [key, some] of teller.tell(this.all)) {
			const [{role, leads}] = some as [Found];
			const els = some.map(({el}) => el);
			const apart = leads ? [] : isTyped(role) ? this.leases.ofFields(key, els) : this.leases.of(key, els);
			// Made short first: there can be thousands, and only the last step has to be one that nobody can turn back.
			const made = new Sum();
			made.say(key);
			some.forEach((one, i) => {
				// The name the page's own guide knows it by, where one thing alone has it.
				const mark = one.record ? "" : attr(one.el, "data-guide") ?? "";
				const marked = isMark(mark) && marks.get(mark) === 1 && !taken(mark);
				const hash = shortHash(`${secret}\n${made}\n${apart[i] ?? ""}`);
				one.id = marked ? mark : leads && i ? `${hash}-${i + 1}` : hash;
				one.twin = some.length > 1 && !marked && !leads;
				const same = [marked ? hash : "", one.steady, one.shows, one.elsewhere].join("\n");
				one.same = same.length > 3 ? shortHash(`${secret}\n${same}`) : "";
				one.kind = kindOf(one);
				one.place = this.clean(one.place, one.record !== null && is(one.record, ROWS)).slice(0, LIMITS.place);
				if (one.place === one.label) one.place = "";
				found.set(one.id, one);
			});
		}
		return found;
	}
	/** Without keys. Many things share a place, so each is looked at once. */
	private clean(words: string, row = false): string {
		let clean = this.cleaned.get(words);
		if (clean === undefined) this.cleaned.set(words, clean = row ? hideSecrets(words) : hideBoxed(words));
		return clean;
	}
}

/** Text longer than a piece may be goes on in lines of its own. */
function piecesPerLine(pieces: readonly Piece[]): Piece[][] {
	if (!pieces.length) return [];
	const lines: Piece[][] = [[]];
	for (const piece of pieces) {
		if (typeof piece !== "string" || piece.length <= LIMITS.piece) {
			if (lines.at(-1)!.length >= LIMITS.pieces) lines.push([]);
			lines.at(-1)!.push(piece);
			continue;
		}
		for (let at = 0; at < piece.length;) {
			const cut = at + LIMITS.piece >= piece.length ? piece.length : piece.lastIndexOf(" ", at + LIMITS.piece);
			const end = cut > at ? cut : at + LIMITS.piece;
			lines.push([piece.slice(at, end).trim()]);
			at = end;
		}
		lines.push([]);
	}
	return lines.filter((line) => line.length);
}

/** About how long some lines are, with each thing to use counted as `found`. */
export function weightOf(lines: readonly Line[], found: number): number {
	return lines.flatMap((line) => line.pieces).reduce((sum, piece) => sum + (typeof piece === "string" ? piece.length + 3 : found), 0);
}

export interface Part {
	name: string;
	lines: Line[];
}
/** Things to use in one part, at most: with the menus' and what the host declared, all of them fit in a snapshot. */
const PART_THINGS = 80;

/** The page in parts of about {@link LIMITS.partBytes}, cut at a heading where one is near. `weigh` says how much a thing takes. */
export function partsOf(lines: readonly Line[], weigh: (one: Found) => number): {parts: Part[]; more: boolean} {
	const parts: Part[] = [];
	let some: Line[] = [];
	let weight = 0;
	let things = 0;
	let under = "";
	let startsUnder = "";
	const wordsOf = (line: Line) => line.pieces.filter((piece): piece is string => typeof piece === "string").join(" ").replace(/^#\s*/u, "");
	/** The column names again, those that sort by a press too. */
	const columnsOf = (line: Line) => line.pieces.map((piece) => typeof piece === "string" ? piece : "declared" in piece ? "" : piece.label).filter(Boolean).join(" ");
	const end = () => {
		if (!some.length) return;
		const heading = some.find((line) => line.heading);
		// Named by the heading it starts under, when it goes on with what the last one was about.
		const name = heading && some.indexOf(heading) <= 2 ? wordsOf(heading) : startsUnder ? `${startsUnder} (continued)` : heading ? wordsOf(heading) : some.map(wordsOf).find(Boolean) ?? "";
		parts.push({name: name.slice(0, LIMITS.partName), lines: some});
		some = [];
		weight = 0;
		things = 0;
		startsUnder = under;
	};
	for (const line of lines) {
		const own = line.pieces.reduce((sum, piece) => sum + (typeof piece === "string" ? utf8Bytes(piece) + 1 : "declared" in piece ? 40 : 20 + weigh(piece)), 4);
		const count = line.pieces.filter((piece) => typeof piece !== "string").length;
		if (weight + own > LIMITS.partBytes || things + count > PART_THINGS || some.length >= LIMITS.lines - 1 || (line.heading && weight > LIMITS.partBytes * 0.7)) end();
		// A table that goes on says its columns again.
		if (!some.length && line.columns && lines.includes(line.columns)) some.push({...line.columns, pieces: [columnsOf(line.columns)]});
		some.push(line);
		weight += own;
		things += count;
		if (line.heading) under = wordsOf(line);
	}
	end();
	return {parts: parts.slice(0, LIMITS.parts), more: parts.length > LIMITS.parts};
}

/** The part most of what is on screen belongs to. */
export function partOnScreen(parts: readonly Part[], view: Window): number {
	let best = 0;
	let most = 0;
	parts.forEach(({lines}, i) => {
		const shown = lines.filter(({el}) => {
			const {top, bottom, height, width} = boxOf(el);
			return (height > 0 || width > 0) && bottom > 0 && top < view.innerHeight;
		}).length;
		if (shown > most) [best, most] = [i, shown];
	});
	return best;
}

/** What an editor made of other elements holds. */
export function editorWords(el: Element, skip: (el: Element) => boolean): string {
	return hideSecrets(wordsIn(el, skip, LIMITS.value));
}
