/**
 * Tells what stands on the page apart. After a reading a thing is known only by its id, so an id must never pass to another
 * record: "Delete" and "Delete" look the same. An id is a hash of what the thing is, of all that its record holds
 * ({@link Holdings}) and of what stands beside that further out. When anything of it is different, the old id is gone.
 */
import type {Found, Word} from "./automatic.js";
import {childrenOf, isFieldRole, isRealLink, isSubmitLike, isTag} from "./dom.js";
import {withoutAgo, withoutNow, withoutCounts, withoutTally, Held, Sum, type Holdings} from "./holdings.js";
import {oneSpace} from "./names.js";
import {all, attr, countIn, drawnIn, is, nearest, nodesIn, parentOf, styleOf, tagOf, textOf, typeOf, upFrom} from "./nodes.js";
import {LAYERS, type Opened, type Openers} from "./openers.js";
import type {PageElementRole} from "./protocol.js";
import {isPaying, riskOf} from "./risk.js";
import {plainWords} from "./secretText.js";

/** What the page itself says is a row or an entry. */
export const RECORDS = "tr, li, article, [role=\"row\"], [role=\"listitem\"], [role=\"article\"], [role=\"treeitem\"]";
/** A part of the page of its own: a heading inside it says nothing about what is outside. */
export const PARTS = "main, nav, aside, section, form, fieldset, dialog, [role=\"main\"], [role=\"navigation\"], [role=\"dialog\"], [role=\"alertdialog\"], [role=\"region\"], [role=\"tabpanel\"], [role=\"search\"], [role=\"form\"], [role=\"menu\"], [role=\"listbox\"]";
/** What is around these says nothing of what is in them any more: a page, or something laid over it. */
const ENDS = "html, body, main, nav, dialog, [role=\"main\"], [role=\"navigation\"], [role=\"dialog\"], [role=\"alertdialog\"], [role=\"menu\"], [role=\"listbox\"]";

const NO_AMOUNTS = new Held().amounts.toString();
const MENUS = "nav, [role=\"navigation\"], [role=\"menubar\"]";
/** Longer than this, nearly every word stands somewhere in it. */
const ROW_WORDS = 1000;
/** More rows than this are records, not the lines of one table of prices. */
const COLUMN_ROWS = 40;
/** Words around a button that still say where it is; more is a part of the page, not a place. */
const NEARBY = 200;
/** The words of a block that nothing but its size says is one. */
const BLOCK_WORDS = 400;
/** What an outer entry is called, in front of the words of an inner one. */
const OUTER_WORDS = 60;
/** With more links than this it is a menu, and what they are called says nothing of a button beside them. */
const NAMING_LINKS = 3;

/** What is written or chosen, several at once; a tick or a switch acts like a button. */
export function isTyped(role: PageElementRole): boolean {
	return role === "textbox" || role === "spinbutton" || role === "combobox";
}

/** Those of a frame that are wanted as people would say them, with a mark between what stands apart. As read: keys included. */
export function sentence(said: readonly Word[], wanted: (word: Word) => boolean): string {
	let words = "";
	for (const word of said) words += !wanted(word) ? "\n" : word.kind === "text" ? word.text : `\n${word.text}\n`;
	let out = "";
	for (const part of words.split("\n")) {
		const plain = part.replace(/\s+/gu, " ").trim();
		if (plain) out += out ? ` | ${plain}` : plain;
	}
	return out;
}
/** The first two things a record says of itself: its number and its name, mostly. */
export function headOf(words: string): string {
	return words.split(" | ").slice(0, 2).join(" | ");
}
const isNaming = ({kind}: Word) => kind === "text" || kind === "name";

function groupBy<K, T>(some: readonly T[], by: (one: T) => K): Map<K, T[]> {
	const groups = new Map<K, T[]>();
	for (const one of some) {
		const group = groups.get(by(one));
		if (group) group.push(one);
		else groups.set(by(one), [one]);
	}
	return groups;
}

export interface TellerOptions {
	holdings: Holdings;
	openers: Openers;
	/** What the walk read inside an element, where there is something to use in it, or it can name a group. */
	said: ReadonlyMap<Element, readonly Word[]>;
	/** The parts of the page that somebody gave a name. */
	named: ReadonlySet<Element>;
}

/** What an element is to those inside it. */
interface Kind {
	record: boolean;
	part: boolean;
	end: boolean;
	layer: boolean;
	page: boolean;
}
function kindOf(el: Element): Kind {
	return {record: is(el, RECORDS), part: is(el, PARTS), end: is(el, ENDS), layer: is(el, LAYERS), page: is(el, "html, body")};
}

/** The things of one look, that is with one role and name. */
interface Alike {
	/** How many of them each element holds. */
	counts: ReadonlyMap<Element, number>;
	/** What holds one that is called after its row: {@link Teller.likeOnes}. */
	like: ReadonlySet<Element> | undefined;
	/** Of links, how many lead to one address. */
	addresses: ReadonlyMap<string, number>;
	/** Of a list, {@link Openers.turnOutside} of its rows. */
	elsewhere: Map<Element, string>;
	/** Of a list, how many blocks of each kind hold one: {@link kinOf}. */
	kin: Map<Element, ReadonlyMap<string, number>>;
	lists: Map<Element, List>;
	/** The same where other entries count too. */
	bareLists: Map<Element, List>;
}
/** What stands beside the entries of a list: for all of them, and for each what names its group. */
interface List {
	title: Held;
	/** The same without what comes and goes. */
	frame: () => string;
	numbers: string;
	leads: ReadonlyMap<Element, Lead>;
}
interface Lead {
	sign: string;
	/** What a card says of it. */
	names: readonly Element[];
}
/** What names the group a record is in, where people should read that: a row above it, a cell it shares, the term before a description. */
export const GROUP_NAMES = "tr, td, th, dt";

/** What is known of one thing once it was looked at. */
interface Told {
	one: Found;
	/** From the inside out. */
	around: readonly Element[];
	/** Its row or entry by the page's own word. */
	record: Element | null;
	/** The largest block that holds nothing else like it. */
	block: Element | null;
	/** Others like it stand in blocks of the same kind beside that one: it is a record too, whatever the page made it of. */
	among: boolean;
	opened: Opened | null;
	/** What names its group. */
	under: readonly Element[];
	/** The cells above and below one that says nothing itself: a plan and its price, over "Buy". */
	column: readonly Element[];
	key: string;
}

export class Teller {
	private readonly chains = new Map<Element, readonly Element[]>();
	private readonly kinds = new Map<Element, Kind>();
	private readonly kin = new Map<Element, string>();
	private readonly opened = new Map<Element, Opened | null>();
	private readonly words = new Map<Element, Map<string, string>>();

	constructor(private readonly options: TellerOptions) {}

	/** Gives each its place, its record and what it is compared by; answers with what their ids are made of. */
	tell(found: readonly Found[]): Map<string, Found[]> {
		const like = this.likeOnes(found);
		const told = [...groupBy(found, ({role, label}) => `${role} ${label}`).values()].flatMap((alike) => this.tellAlike(alike, like.get(alike[0]!)));
		// A field is known by few words, so that it stays the same one while others are filled in. Where that leaves several, by all.
		for (const some of groupBy(told, ({key}) => key).values()) {
			if (some.length < 2 || !isTyped(some[0]!.one.role)) continue;
			const more = some.map(({record, block}) => this.sums([record, block], "steady"));
			// Rows that are empty so far say all the same. The first one keeps what it is known by when the next is added.
			if (new Set(more).size > 1) some.forEach((each, i) => { each.key += `\n${more[i]}`; });
		}
		return new Map([...groupBy(told, ({key}) => key)].map(([key, some]) => [key, some.map(({one}) => one)]));
	}

	// ── What is around it ──

	/** {@link kinOf}, looked at once: a list is gone through for every kind of button in it. */
	private kinOf(el: Element): string {
		let kin = this.kin.get(el);
		if (kin === undefined) this.kin.set(el, kin = kinOf(el));
		return kin;
	}
	private chainOf(el: Element): readonly Element[] {
		const parent = drawnIn(el);
		if (!parent) return [];
		let chain = this.chains.get(parent);
		if (!chain) this.chains.set(parent, chain = [...upFrom(parent)]);
		return chain;
	}
	private readonly kindOf = (el: Element): Kind => {
		let kind = this.kinds.get(el);
		if (!kind) this.kinds.set(el, kind = kindOf(el));
		return kind;
	};
	private openedBy(around: readonly Element[]): Opened | null {
		const layer = around.find((box) => this.kindOf(box).layer);
		if (!layer) return null;
		let opened = this.opened.get(layer);
		if (opened === undefined) this.opened.set(layer, opened = this.options.openers.of(layer));
		return opened;
	}
	private held(el: Element): Held {
		return this.options.holdings.of(el);
	}
	private sums(els: ReadonlyArray<Element | null>, which: "all" | "steady"): string {
		return els.map((el) => (el ? this.held(el)[which].toString() : "")).join(" ");
	}

	/**
	 * A button can be called after its row: "Cancel the order of Caio", "Cancel the order of Ana". Where the others stand that are called the same but for
	 * that. It is only used to know which rows are entries too, and name none below them: "Delete customer" and "Delete invoices" are two things.
	 */
	private likeOnes(found: readonly Found[]): Map<Found, ReadonlySet<Element>> {
		const alone = [...groupBy(found, ({role, label}) => `${role} ${label}`).values()].filter((some) => some.length === 1).map(([one]) => one!);
		const called = [...groupBy(alone, ({role, label}) => `${role} ${plainWords(label).split(" ")[0]}`).values()].filter((some) => some.length > 1).flat();
		const like = new Map<Found, ReadonlySet<Element>>();
		for (const some of groupBy(called, (one) => `${one.role} ${this.patternOf(one)}`).values()) {
			if (some.length < 2) continue;
			const around = new Set(some.flatMap(({el}) => [el, ...this.chainOf(el)]));
			for (const one of some) like.set(one, around);
		}
		return like;
	}
	/** Its name without the words that its row says too. */
	private patternOf({el, label}: Found): string {
		const own = textOf(el).trim().length + 2;
		const box = this.chainOf(el).find((each) => this.kindOf(each).record || textOf(each).trim().length > own);
		if (!box || textOf(box).length > ROW_WORDS) return label;
		const said = new Set(plainWords(textBeside(box, el)).split(" "));
		return plainWords(label).split(" ").filter((word) => !said.has(word)).join(" ") || label;
	}

	private tellAlike(alike: readonly Found[], like?: ReadonlySet<Element>): Told[] {
		const counts = new Map<Element, number>();
		for (const {el} of alike) {
			counts.set(el, (counts.get(el) ?? 0) + 1);
			for (const box of this.chainOf(el)) counts.set(box, (counts.get(box) ?? 0) + 1);
		}
		const addresses = new Map<string, number>();
		if (alike[0]!.role === "link") for (const {el} of alike) addresses.set(attr(el, "href") ?? "", (addresses.get(attr(el, "href") ?? "") ?? 0) + 1);
		const group: Alike = {counts, like, addresses, elsewhere: new Map(), kin: new Map(), lists: new Map(), bareLists: new Map()};
		return alike.map((one) => this.tellOne(one, group));
	}

	private tellOne(one: Found, group: Alike): Told {
		const {counts} = group;
		const {el, role} = one;
		const around = this.chainOf(el);
		const own = this.held(el);
		const opened = this.openedBy(around);
		// A link is what it is called and where it leads: in a menu nothing else, and so it keeps its id on every screen. Elsewhere a script can take
		// it over, and many have an address that says nothing of which: there what stands around it is compared too.
		const leads = role === "link" && isRealLink(el) && riskOf(one) === "none";
		const inMenu = leads && around.some((box) => is(box, MENUS));

		const records = around.filter((box) => this.kindOf(box).record);
		// Never by its other buttons alone: they are the same on every record, and the words may be further out.
		const record = records.find((box) => this.held(box).says > own.says) ?? records.find((box) => this.held(box).count > own.count) ?? null;
		const inside = record ? around.slice(0, around.indexOf(record)) : around;
		const crowd = inside.findIndex((box) => counts.get(box)! > 1);
		let block = inside[crowd - 1] ?? null;
		const among = crowd === 0 || (block !== null && this.hasKin(inside[crowd]!, block, group));
		let wide: Element | null = null;
		let told = true;
		if (!record && !among) ({block, wide, told} = blockOf(el, around, this.options.holdings, this.kindOf, (box) => counts.get(box)! > 1));
		// Where its row or block says nothing but its name, as in a grid without rows, only what stands beside that can say more.
		const bare = this.held(record ?? block ?? el).says <= own.says;
		const column = bare ? columnOf(el, around) : [];
		// Whether something says of which entry of a list it is. Cards that only look alike can all be about one customer, who is chosen elsewhere: "Block
		// access", "Block payments". So can a row that alone has such a button: "Delete store", in a list of settings.
		const end = around.findIndex((box) => this.kindOf(box).end);
		const outside = record ? around.slice(around.indexOf(record) + 1) : [];
		const isTold = !bare && outside.slice(0, end < 0 ? undefined : end + 1 - around.indexOf(record!)).some((box) => counts.get(box)! > 1);
		// It keeps its id then, but a yes is for what was chosen elsewhere too: outside of it and of the rows beside it that have such a button.
		if (isTold && riskOf(one) !== "none") one.elsewhere = this.elsewhere(outside[0]!, group);
		const core = record ?? block ?? el;
		const under: Element[] = [];
		const beside = (all: boolean) => record || crowd >= 0 ? this.besideOf(core, core === el ? around : around.slice(around.indexOf(core) + 1), group, {bare, all, under}) : [];
		one.record = record ?? (among ? block : null);

		if (leads) {
			one.leads = true;
			const place = inMenu || (group.addresses.get(attr(el, "href") ?? "") === 1 && isOfOne(el)) ? "" : [this.sums([record, block], "steady"), !told && wide ? this.options.holdings.stays(wide, "frame").toString() : "", ...beside(true), withoutCounts(one.section)].join("\n");
			one.strict = [attr(el, "href"), place].join("\n");
			const link: Told = {one, around, record, block, among, opened, under: [...new Set(under)], column, key: JSON.stringify([role, one.label, attr(el, "href"), place])};
			this.place(link);
			return link;
		}

		const typed = isTyped(role);
		const risk = riskOf(one);
		const section = typed || risk === "none" ? withoutCounts(one.section) : withoutTally(one.section);
		const from = opened?.sign ?? "";
		let key: string;
		// What no record tells apart may be for another by now, once something else was pressed or chosen: the customer at the top of the page.
		const turn = isTold || risk === "none" || isFieldRole(role) ? "" : this.options.openers.turn;
		if (typed) {
			const title = record ? this.options.holdings.titleOf(record) : null;
			const words = title?.says ? title.steady : record ? this.held(record).steady : "";
			key = JSON.stringify([role, one.label, own.steady.toString(), String(words), record ? beside(false) : [], section, from]);
			one.steady = [this.sums([record, block], "steady"), ...beside(true), section, from, isTold ? "" : this.options.openers.turn].join("\n");
			one.strict = record || among ? [this.sums([record, block], "all"), one.steady].join("\n") : one.steady;
		} else {
			// A form's own button stays the same one while the form is filled in, and so do its ticks.
			const waits = !record && !among && (isSubmitLike(el) || isFieldRole(role));
			// What is further around a button may change at any time. Only for what can do harm that has to be the same.
			const far = risk === "none" || (told && (waits || risk !== "confirm")) ? null : wide;
			const isPart = far !== null && (told || this.kindOf(far).part);
			const near = far && (!isPart || far === block) ? null : block;
			// Who pays says yes to a sum, wherever on the screen that stands. In a row it is the row's.
			const hasSum = column.length > 0 || (isTold && this.options.holdings.amountsIn(record ?? block!) !== NO_AMOUNTS);
			const screen = risk === "confirm" && !hasSum && isPaying(one) ? around.find((box) => this.kindOf(box).end) : undefined;
			key = JSON.stringify([
				role, one.label, risk === "none" ? "" : withoutTally(one.title), own.all.toString(), this.sums([record || among || waits ? near : null, record], waits ? "steady" : "all"), !near || record || among || waits ? "" : this.options.holdings.stays(near, "all").toString(), far ? this.options.holdings.stays(far, isPart || waits ? "frame" : "all").toString() : "",
				beside(risk !== "none"), section, from, screen ? this.options.holdings.amountsIn(screen) : "", (record && !bare) || waits || risk === "none" ? "" : this.announcedBeside(one, around),
				this.sums(column, "all"), turn, isTold || risk === "none" ? "" : floatsAt(around),
			]);
			one.strict = key;
			// What a form says of itself changes while it is filled in: a tick in one is known by its name, as a field is, and all else is compared.
			if (waits && isFieldRole(role) && nearest(el, "form")) {
				one.steady = key;
				key = JSON.stringify([role, one.label, section, from]);
			}
		}
		const all: Told = {one, around, record, block, among, opened, under: [...new Set(under)], column, key};
		this.place(all);
		return all;
	}

	/** Asked once for all rows of a list: there can be thousands. */
	private elsewhere(list: Element, {counts, elsewhere}: Alike): string {
		let known = elsewhere.get(list);
		if (known === undefined) elsewhere.set(list, known = this.options.openers.turnOutside(childrenOf(list).filter((row): row is Element => counts.has(row as Element))));
		return known;
	}

	/** Messages come and go, so they are no part of a record. But where nothing else stands beside a button, one says what it is for. */
	private announcedBeside({el}: Found, around: readonly Element[]): string {
		const own = this.held(el);
		const none = new Held().live.toString();
		const box = around.find((each) => this.held(each).says > own.says || this.held(each).live.toString() !== none);
		return box && this.held(box).says <= own.says ? this.held(box).live.toString() : "";
	}

	/** Whether others like it stand in blocks of the same kind, side by side. */
	private hasKin(list: Element, block: Element, group: Alike): boolean {
		return (this.kinIn(list, group).get(this.kinOf(block)) ?? 0) > 1;
	}
	private kinIn(list: Element, {counts, kin}: Alike): ReadonlyMap<string, number> {
		let blocks = kin.get(list) as Map<string, number> | undefined;
		if (!blocks) {
			kin.set(list, blocks = new Map());
			for (const node of childrenOf(list)) {
				if (!counts.has(node as Element)) continue;
				const like = this.kinOf(node as Element);
				blocks.set(like, (blocks.get(like) ?? 0) + 1);
			}
		}
		return blocks;
	}

	/**
	 * What stands beside a record says which list it is of: the title of a card that holds several, the row above that names a group, the name
	 * of an outer entry. Other entries are left out, whether they have such a button or not: they come and go. `all`: at every step out, for what
	 * must never be mistaken. Else for each list it is in the first such words. Adds what names its group to `under`.
	 */
	private besideOf(from: Element, outer: readonly Element[], group: Alike, {bare, all, under}: {bare: boolean; all: boolean; under: Element[]}): string[] {
		const found: string[] = [];
		let wanted = true;
		let before = 0;
		let inner = from;
		for (const box of outer) {
			const {record, end} = this.kindOf(box);
			if (end) break;
			const count = group.counts.get(box)!;
			if (before && count > before) wanted = true;
			before = count;
			if (wanted || record || all) {
				const {title, frame, numbers, leads} = this.listIn(box, group, bare);
				const lead = leads.get(inner);
				const says = title.count > 0 || lead !== undefined;
				if (says) found.push([wanted ? title.named : frame(), numbers, all ? title.typed : "", lead?.sign ?? ""].join(" "));
				under.push(...lead?.names ?? []);
				// The next one out is told by its own words again.
				wanted = wanted ? record || !says : record;
			}
			inner = box;
		}
		return found;
	}
	private listIn(box: Element, group: Alike, bare: boolean): List {
		const known = bare ? group.bareLists : group.lists;
		let list = known.get(box);
		if (!list) known.set(box, list = this.readList(box, group, bare));
		return list;
	}
	private readList(box: Element, group: Alike, bare: boolean): List {
		const {counts} = group;
		const kin = this.kinIn(box, group);
		const nodes = childrenOf(box);
		const children = nodes.filter((node): node is Element => typeOf(node) === 1);
		const holders = children.filter((child) => counts.has(child));
		const isList = holders.length > 1;
		const cells = (row: Element) => childrenOf(row).filter((node) => typeOf(node) === 1).length;
		// A row with fewer cells than those with such a button names the ones below it.
		let least = -1;
		let most: number | undefined;
		const sharing = new Map<Element, readonly Element[]>();
		let shared: Array<{rows: number; cell: Element}> = [];
		for (const child of children) {
			if (!isTag(child, "tr")) continue;
			if (shared.length) sharing.set(child, shared.map(({cell}) => cell));
			shared = shared.map(({rows, cell}) => ({rows: rows - 1, cell})).filter(({rows}) => rows > 0);
			for (const cell of childrenOf(child)) {
				const rows = typeOf(cell) === 1 ? Number(attr(cell as Element, "rowspan") ?? 1) - 1 : 0;
				if (rows > 0) shared.push({rows, cell: cell as Element});
			}
		}
		// Not one that only lacks the cell it shares with the row above.
		const isShort = (row: Element) => !sharing.has(row) && cells(row) < (least < 0 ? least = holders.reduce((few, holder) => Math.min(few, cells(holder)), Infinity) : least);
		// The details of a record that open below it are such a row too. One that names a group looks like the one the table begins with.
		const looks = (row: Element) => `${this.kinOf(row)} ${childrenOf(row).filter((node) => typeOf(node) === 1).map((cell) => `${this.kinOf(cell as Element)}:${attr(cell as Element, "colspan") ?? ""}`).join(" ")}`;
		const begins = children.find((child) => counts.has(child) || (isTag(child, "tr") && isShort(child)));
		const isTitle = (el: Element) => isShort(el) && begins !== undefined && !counts.has(begins) && looks(el) === looks(begins);

		// Where all stand under terms, each is told by its own.
		const terms = holders.length > 0 && holders.every((holder) => isTag(holder, "dd") && children.slice(0, children.indexOf(holder)).some((child) => isTag(child, "dt")));
		const leads = new Map<Element, Lead>();
		let term: Element | null = null;
		let heading: Element | null = null;
		// Whatever stands between two of them, the later ones can be under it, though it looks just like them.
		let run: Element[] = [];
		let sign = "";
		let isOpen = false;
		for (const child of children) {
			if (counts.has(child)) {
				if (isOpen) {
					const sum = new Sum();
					for (const one of run) sum.add(this.held(one).named);
					sign = sum.toString();
					isOpen = false;
				}
				const named = new Set([...(terms ? [term!] : []), ...(heading ? [heading] : []), ...sharing.get(child) ?? []]);
				if (named.size || run.length) {
					// A row that is not like the others can be for all of them, or for a group of its own: "Delete all".
					const isLine = !isTag(child, "tr") || sharing.has(child) || cells(child) >= (most ??= children.reduce((many, row) => isTag(row, "tr") ? Math.max(many, cells(row)) : many, 0));
					leads.set(child, {
						sign: [sign, ...[...named].map((one) => this.held(one).named.toString())].join(" "),
						names: [...named].filter((one) => is(one, GROUP_NAMES) && (!isTag(one, "tr") || (isLine && isTitle(one)))),
					});
				}
			} else if (!group.like?.has(child)) {
				if (!isOpen) run = [];
				isOpen = true;
				run.push(child);
				if (isTag(child, "dt")) term = child;
				if (!kin.has(this.kinOf(child)) || (isTag(child, "tr") && isShort(child))) heading = child;
			}
		}
		// Those between them are told of above: the ones that come after some would be new with each that comes or goes.
		const between = new Set(isList ? children.slice(children.indexOf(holders[0]!), children.indexOf(holders.at(-1)!)).filter((child) => !counts.has(child)).map((child) => this.kinOf(child)) : []);
		const leaveOut = (child: Element) => counts.has(child) || group.like?.has(child) === true || (terms && isTag(child, "dt")) || (!bare && (is(child, RECORDS) || (isList && (kin.has(this.kinOf(child)) || between.has(this.kinOf(child))))));
		let frame: string | undefined;
		return {
			title: this.options.holdings.beside(box, leaveOut), leads,
			frame: () => frame ??= this.options.holdings.frameBeside(box, leaveOut).toString(),
			// "12" right in a card can be its name. Further in, or beside other words, a number counts something.
			numbers: nodes.filter((node) => typeOf(node) !== 1 || (!leaveOut(node as Element) && this.held(node as Element).size <= 12)).map((node) => textOf(node).trim()).filter((text) => /^\d{1,12}$/u.test(text)).join(" "),
		};
	}

	// ── What a card says of where it is ──

	private place(told: Told): void {
		const {one, key} = told;
		one.place = this.placeOf(told, true);
		if (riskOf(one) === "none") return;
		one.shows = this.placeOf(told, false);
		one.strict = [one.strict || key, one.shows, one.elsewhere].join("\n");
	}
	/** `passing`: with what is another at the next look all the same. Without, what a part holds that can be folded goes as a number, open or not. */
	private placeOf(told: Told, passing: boolean): string {
		const {one, record, block, among, opened, under, column} = told;
		const said = (box: Element) => this.saidIn(box, passing);
		const words = (box: Element, ...kinds: Array<Word["kind"]>) => sentence(said(box), ({kind, of}) => of !== one && kinds.includes(kind));
		const from = record ?? (among ? block : null);
		let place = "";
		let box = from;
		if (from) {
			place = isTyped(one.role) ? words(from, "text", "name") || words(from, "held") : words(from, "text", "name", "held");
			// An entry made of nothing but buttons has its name on one of them.
			if (!column.length) place ||= sentence(said(from).slice(0, Math.max(said(from).findIndex(({of}) => of === one), 0)), ({kind}) => kind !== "id" && kind !== "folded");
		}
		// A row above is in the column already.
		const names = under.filter((each) => !column.length || !isTag(each, "tr")).map((each) => words(each, "text", "name").slice(0, OUTER_WORDS));
		if (column.length) names.push(column.map((each) => words(each, "text", "name")).filter(Boolean).join(" | ").slice(0, NEARBY));
		// What stands beside a field changes while it is filled in: it is told by its form.
		if (!names.some(Boolean) && !place) {
			const near = isTyped(one.role) ? null : this.nearby(told, passing);
			place = near?.words ?? "";
			place ||= one.section;
			box ??= near?.box ?? null;
		}
		const outer = told.around.slice(told.around.indexOf(from ?? told.around[0]!) + 1).filter((box) => this.kindOf(box).record).map((box) => {
			const depth = this.depthOf(box);
			return headOf(sentence(said(box), (word) => isNaming(word) && word.of !== one && word.depth === depth)).slice(0, OUTER_WORDS);
		});
		const plain = (part: string) => part.split(" | ").map((some) => (passing ? withoutAgo(some) : withoutNow(withoutAgo(some))).trim()).filter(Boolean).join(" | ") || part;
		const parts = [opened?.words ?? "", ...(from ? outer.reverse() : []), ...names, place].map(plain);
		const folded = passing ? [] : [box, ...under, ...column].flatMap((each) => each ? said(each).filter(({kind}) => kind === "folded").map(({text}) => text) : []);
		return [...new Set(parts), ...folded].filter(Boolean).join(" | ");
	}
	private saidIn(box: Element, passing: boolean): readonly Word[] {
		const said = this.options.said.get(box) ?? [];
		return said.some((word) => word.aside || word.passing) ? said.filter((word) => !word.aside && (passing || !word.passing)) : said;
	}
	/** In how many rows and entries it stands, itself included. */
	private depthOf(box: Element): number {
		return [box, ...this.chainOf(box)].filter((each) => this.kindOf(each).record).length;
	}
	/** The few words around something that stands in no record. What a link is called says something of a button, never of another link. */
	private nearby({one, around}: Told, passing: boolean): {words: string; box: Element | null} {
		const names = one.role === "link" ? "none" : one.role === "button" ? "all" : "links";
		for (const box of around) {
			const words = this.wordsIn(box, names, passing);
			if (words) return {words: words.length <= NEARBY ? words : "", box};
			if (this.kindOf(box).end || this.options.named.has(box)) return {words: "", box};
		}
		return {words: "", box: null};
	}
	/** Many things share the element around them, so its words are put together once. */
	private wordsIn(box: Element, names: "none" | "links" | "all", passing: boolean): string {
		const said = this.saidIn(box, passing);
		if (!said.length) return "";
		const way = `${names} ${passing}`;
		let known = this.words.get(box);
		if (!known) this.words.set(box, known = new Map());
		let words = known.get(way);
		if (words === undefined) {
			const isMenu = said.filter(({kind}) => kind === "name").length > NAMING_LINKS;
			known.set(way, words = sentence(said, ({kind, of}) => kind === "text" || (kind === "name" && !isMenu && (names === "all" || (names === "links" && (of === null || of.role === "link"))))));
		}
		return words;
	}
}

interface Block {
	block: Element | null;
	/** The first around it that is no block any more and says something: "Delete" under a long letter is for that letter. */
	wide: Element | null;
	/** Whether the block says something of its own. "Actions" says little, so what can do harm is told by both. */
	told: boolean;
	/** It ends where another like it stands. */
	among: boolean;
}
/** Whether the words in a label are what the field in it is called. */
function isNamedBy(el: Element, label: Element): boolean {
	const name = attr(el, "aria-label");
	return !name || oneSpace(name) === oneSpace(textOf(label));
}
/** What something is told by when nothing says which row or entry it is in: the few words around it. */
function blockOf(el: Element, around: readonly Element[], holdings: Holdings, kind: (box: Element) => Kind, holdsLike: (box: Element) => boolean): Block {
	// What it is called itself says nothing of what it is for, also where that stands around it.
	const label = around.find((box) => isTag(box, "label"));
	const own = holdings.of(label && isNamedBy(el, label) ? label : el);
	let block: Element | null = null;
	let grows = true;
	for (const box of around) {
		if (kind(box).page) break;
		if (box === label) continue;
		if (holdsLike(box)) return {block, wide: null, told: true, among: true};
		const {size, count, says} = holdings.of(box);
		if (block && size > BLOCK_WORDS) grows = false;
		if (grows && count > own.count) block = box;
		if (says > own.says && (!grows || kind(box).part)) {
			const told = block !== null && holdings.of(block).says > own.says;
			return {block, wide: box, told, among: false};
		}
	}
	return {block, wide: null, told: true, among: false};
}

const PRESSED_NODES = 600;
/** What something that was pressed is for, for what that opens. `wordsOf` says what people see in a record. */
export function tellAround(el: Element, holdings: Holdings, wordsOf: (record: Element) => string): Opened {
	const own = holdings.of(el);
	const around = [...upFrom(el)].slice(1);
	const looks = (other: Element) => `${textOf(other).trim()} ${attr(other, "aria-label") ?? ""}`;
	// A press has to be over at once, so nothing large is looked at: what stands in such a part is told by nobody.
	const isLarge = (box: Element) => countIn(box) > PRESSED_NODES;
	const records = around.filter((box) => is(box, RECORDS) && !isLarge(box) && holdings.of(box).says > own.says);
	// A whole row can be what is pressed.
	if (is(el, RECORDS)) records.unshift(el);
	const {block, wide, told, among} = records[0] ? {block: records[0], wide: null, told: true, among: true} : blockOf(el, around, holdings, (box) => ({...kindOf(box), page: is(box, "html, body") || isLarge(box)}), (box) => all(box, tagOf(el)).some((other) => other !== el && looks(other) === looks(el)));
	const what = told ? block : wide ?? block;
	const sign = [own.all, what && holdings.of(what).all, ...records.slice(1).map((box) => holdings.of(box).all)].join(" ");
	// The name of an outer entry goes in front of the inner one's: its words are all of it.
	const names = among && block ? [...records.slice(1).reverse(), block].map(wordsOf) : [];
	return {sign, words: names.map((name, i) => name.slice(0, i === names.length - 1 ? OUTER_WORDS : OUTER_WORDS / 2)).filter(Boolean).join(" | ")};
}

/** Whether a link's address says which thing it is for: `/orders/5`, and not `/edit` or `/v2/cart`. */
function isOfOne(link: Element): boolean {
	return (attr(link, "href") ?? "").replace(/^[a-z]+:\/\/[^/]*/iu, "").split(/[/?&#=]/u).some((part) => /\d/u.test(part) && !/^v\d+$/iu.test(part));
}
/** What stands in `box` besides `el`, each piece apart: cells follow each other without a space. */
function textBeside(box: Node, el: Element): string {
	return nodesIn(box).map((node) => node === el ? "" : typeOf(node) === 3 ? node.nodeValue ?? "" : typeOf(node) === 1 ? textBeside(node, el) : "").join(" ");
}
/** The other cells of its column, where its own row says nothing: tables of prices have a row of nothing but "Buy". */
function columnOf(el: Element, around: readonly Element[]): Element[] {
	const cell = [el, ...around].find((box) => is(box, "td, th"));
	const row = cell && around.find((box) => isTag(box, "tr"));
	const table = row && around.find((box) => isTag(box, "table"));
	if (!cell || !row || !table) return [];
	const rows = all(table, "tr").filter((some) => nearest(some, "table") === table);
	if (rows.length > COLUMN_ROWS) return [];
	const spanOf = (some: Element, name: string) => Math.min(Math.max(Number(attr(some, name)) || 1, 1), 1000);
	// Where each cell stands, for one can reach into the rows below it and push theirs aside.
	const placed: Array<{one: Element; row: Element; from: number; to: number}> = [];
	let reaching: Array<{from: number; to: number; rows: number}> = [];
	let section: Element | null = null;
	for (const some of rows) {
		if (parentOf(some) !== section) reaching = [];
		section = parentOf(some);
		let from = 0;
		const added: typeof reaching = [];
		for (const node of childrenOf(some)) {
			if (typeOf(node) !== 1 || !is(node as Element, "td, th")) continue;
			for (let over = true; over;) {
				over = false;
				for (const {from: start, to} of reaching) if (from >= start && from < to) [from, over] = [to, true];
			}
			const to = from + spanOf(node as Element, "colspan");
			placed.push({one: node as Element, row: some, from, to});
			added.push({from, to, rows: spanOf(node as Element, "rowspan")});
			from = to;
		}
		reaching = [...reaching, ...added].map((each) => ({...each, rows: each.rows - 1})).filter((each) => each.rows > 0);
	}
	const at = placed.find(({one}) => one === cell)?.from ?? -1;
	return placed.filter(({row: other, from, to}) => other !== row && from <= at && at < to && to - from < 3).map(({one}) => one);
}
/** A toolbar that follows the mouse is for what it lies on. Told by where the page put it: at an edge of the window that stays, however large that is. */
function floatsAt(around: readonly Element[]): string {
	for (const box of around) {
		if (is(box, LAYERS)) return "";
		const style = styleOf(box);
		if (style?.position !== "absolute" && style?.position !== "fixed") continue;
		const edges = [style.top, style.right, style.bottom, style.left].map((edge) => Math.round(parseFloat(edge)) || 0);
		return [Math.min(edges[0]!, edges[2]!), Math.min(edges[1]!, edges[3]!), style.transform].join(" ");
	}
	return "";
}

/** What makes one block look like the next in a list. */
function kinOf(el: Element): string {
	return `${tagOf(el)}.${(attr(el, "class") ?? "").trim().split(/\s+/u)[0]}`;
}
