/**
 * What tells one record of a page from another: everything it holds, in its order, seen or hidden, private or not. None of that
 * leaves the page. It is only compared, and goes as a number into the salted hash an id is made of ({@link Teller}).
 */
import {sha256} from "./address.js";
import {childrenOf, isFieldRole, isSecretElement, isTag, inferRole} from "./dom.js";
import {attr, attributesOf, first, is, nodesIn, parentOf, tagOf, textOf, typeOf} from "./nodes.js";
import {isSecretName} from "./secretText.js";

/** Primes just below 2^26, and a base for each: every product stays a whole number. */
const [P, Q] = [67_108_859, 67_108_837];
let [seed, B, C] = [0, 31_415_927, 27_182_819];
/** Of this tab, and random: nobody can write a text, or a row of them, that comes to the same number as another. */
export function seedNumbers(salt: string): void {
	const bytes = sha256(salt);
	const number = (from: number) => bytes.slice(from, from + 4).reduce((sum, byte) => (sum << 8) | byte, 0) >>> 0;
	[seed, B, C] = [number(0), 2 ** 24 + number(4) % 2 ** 24, 2 ** 24 + number(8) % 2 ** 24];
}
/** 53 bits for a text (cyrb53). It is fast, and nothing is safe by it alone. */
function numberOf(text: string): number {
	let a = 0xdeadbeef ^ seed;
	let b = 0x41c6ce57 ^ seed;
	for (let i = 0; i < text.length; i += 1) {
		const code = text.charCodeAt(i);
		a = Math.imul(a ^ code, 2654435761);
		b = Math.imul(b ^ code, 1597334677);
	}
	a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
	b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
	return 4294967296 * (2097151 & b) + (a >>> 0);
}

/** One number for things in a row. Two can be put together, so an element around a record adds nothing by being there. */
export class Sum {
	private a = 0;
	private b = 0;
	private powerA = 1;
	private powerB = 1;
	say(text: string): void {
		const number = numberOf(text);
		this.a = (this.a * B + number % P) % P;
		this.b = (this.b * C + number % Q) % Q;
		this.powerA = (this.powerA * B) % P;
		this.powerB = (this.powerB * C) % Q;
	}
	add(next: Sum): void {
		this.a = (this.a * next.powerA + next.a) % P;
		this.b = (this.b * next.powerB + next.b) % Q;
		this.powerA = (this.powerA * next.powerA) % P;
		this.powerB = (this.powerB * next.powerB) % Q;
	}
	toString(): string {
		return `${this.a}.${this.b}`;
	}
}

/** One number for things in no order: the same prices are the same, also when a carousel turns. */
class Bag {
	private total = 0;
	private count = 0;
	say(text: string): void {
		this.total = (this.total + numberOf(text) % P) % P;
		this.count += 1;
	}
	add(next: Bag): void {
		this.total = (this.total + next.total) % P;
		this.count += next.count;
	}
	toString(): string {
		return `${this.total}.${this.count}`;
	}
}

/** "5 minutes ago", "há 2 h", "em 3 dias": the same record says another a moment later. */
const LONG_UNIT = "(?:secs?|seconds?|mins?|minutes?|hrs?|hours?|days?|weeks?|months?|years?|segs?|segundos?|minutos?|horas?|dias?|días?|sem|semanas?|mes|mês|meses|anos?|años?)";
/** "Rope in 5 m" is no time. */
const UNIT = `(?:s|m|h|d|w|y|${LONG_UNIT})`;
const AGO = new RegExp(`(?:^|\\s)(?:(?:\\d+|an?|one)\\s?${UNIT} ago|(?:\\d+|uma?|una?)\\s?${UNIT} atr[aá]s|(?:h[aá]|hace) (?:\\d+|an?|one|uma?|una?)\\s?${UNIT}|(?:in|em|en|dentro de) (?:\\d+|an?|one|uma?|una?)\\s?${LONG_UNIT}|just now|agora mesmo|ahora mismo)(?=$|[\\s,.;·|)])`, "giu");
/** Only a short text is, or holds, a time like that. */
const SHORT = 80;
export function withoutAgo(text: string): string {
	return text.length > SHORT ? text : text.replace(AGO, "");
}

const AMOUNT = /[$€£¥₹]\s?\d[\d.,]*|\d[\d.,]*\s?(?:[€£₹%])|\b\d[\d.,]*[.,]\d\d\b/gu;
const NUMBER = /^[([]?\d[\d.,:]*(?:[-–/]\d[\d.,]*)?[)\]]?$/u;
/**
 * Without sums, and without what counts something: "Orders (3)", "3 selected", "1–10 of 57". "Order 7", "1042" and "11/2026" keep their
 * number, and with `alone` one that is all there is: a badge counts, but a table can be called "12".
 */
export function withoutCounts(text: string, alone = false): string {
	if (!/\d/u.test(text) || (alone && /^\d+$/u.test(text))) return text;
	const words = text.replace(AMOUNT, " ").trim().split(/\s+/u);
	return words.filter((word, i) => !NUMBER.test(word) || /^(?:\d{1,2}[-/]){0,2}\d{4,}$/u.test(word)
		|| (/^\d+$/u.test(word) && i > 0 && /\p{L}$/u.test(words[i - 1]!) && !/^(?:of|de|from|page|página)$/iu.test(words[i - 1]!) && !/^\p{L}/u.test(words[i + 1] ?? ""))).join(" ");
}

/** Of a heading, for what can do harm: only the number in brackets is surely how many there are. */
export function withoutTally(text: string): string {
	return text.replace(/[([]\s*\d[\d.,]*\s*[)\]]/gu, "").trim();
}

const MONEY = /\p{Sc}|\b(?:usd|eur|brl|gbp|reais|euros?|dollars?)\b/iu;
const TIME = /^(\D*?)(?:(\d{1,3}):)?(\d{1,3}):([0-5]\d)(\D*)$/u;
const COUNTDOWN = /^(\D*)(\d{1,5})(\D*)$/u;
const HOUR = /(^|[^\d:])(\d{1,2}):(\d{2})(?::\d{2})?(?![\d:])(?:\s?([ap])\.?m\b\.?)?/iu;
/** Without "10:32" at that very moment: a clock on the wall says another a minute later. What else is said with it stays, for it can be an appointment. */
export function withoutNow(text: string): string {
	const said = text.includes(":") ? HOUR.exec(text) : null;
	if (!said) return text;
	const half = said[4]?.toLowerCase();
	const hours = Number(said[2]) % (half ? 12 : 24) + (half === "p" ? 12 : 0);
	const date = new Date();
	const off = Math.abs(hours * 60 + Number(said[3]) - date.getHours() * 60 - date.getMinutes());
	return Math.min(off, 1440 - off) <= 1 ? text.replace(said[0], said[1]!) : text;
}
/** Two looks may be so many seconds off. */
const CLOCK_OFF = 1.2;
/**
 * The clocks on a page, "Expires in 0:59": what they say is no part of a record. Known by keeping time between two looks, because
 * any other number may be all that tells two records apart.
 */
export class Clocks {
	private readonly seen = new WeakMap<Node, {rest: string; seconds: number; at: number; times: number; moved: number}>();

	/** Whether `node` was seen to be one. */
	knows(node: Node, box = parentOf(node)): boolean {
		const text = (node.nodeValue ?? "").trim();
		return (text !== "" && withoutNow(text) === "") || [node, box].some((one) => one !== null && (this.seen.get(one)?.times ?? 0) > 0);
	}
	/** Whether `text`, which `node` says at `now` (in seconds), is one. */
	runs(node: Node, text: string, now: number): boolean {
		// A total that is counted up is none.
		if (MONEY.test(text)) return false;
		const time = TIME.exec(text);
		const count = time ? null : COUNTDOWN.exec(text);
		if (!time && !count) return false;
		const rest = time ? `${time[1]}:${time[5]}` : `${count![1]}|${count![3]}`;
		const seconds = time ? Number(time[2] ?? 0) * 3600 + Number(time[3]) * 60 + Number(time[4]) : Number(count![2]);
		// Its text is often put in anew: then the element is what stays.
		const parent = parentOf(node);
		const key = parent && nodesIn(parent).length === 1 ? parent : node;
		const before = this.seen.get(key);
		if (!before || before.rest !== rest) {
			this.seen.set(key, {rest, seconds, at: now, times: 0, moved: 0});
			return false;
		}
		const passed = now - before.at;
		const moved = Math.abs(seconds - before.seconds);
		if (moved || passed > 2) {
			const keeps = moved > 0 && Math.abs(moved - passed) <= CLOCK_OFF;
			Object.assign(before, {seconds, at: now, times: keeps ? before.times + 1 : 0, moved: keeps ? before.moved + moved : 0});
		}
		// A bare number could be a record's that happens to move as fast: it has to do so twice.
		return before.times > 0 && (time !== null || /^\s*(?:s|secs?|seconds?|segs?|segundos?)\b/iu.test(count![3]!) || (before.times > 1 && before.moved >= 3));
	}
}

/** The lists that go on by themselves, a feed or a chat: their entries are no part of what stands beside them. See {@link Living}. */
export class Feeds {
	private readonly known = new WeakMap<Element, Set<string>>();

	learn(box: Element, look: string): void {
		this.known.set(box, new Set([...this.known.get(box) ?? [], look]));
	}
	/** Whether `entry` is one that comes and goes in `box`. */
	passes(box: Element, entry: Element): boolean {
		const kinds = this.known.get(box);
		return kinds !== undefined && !FLOWING.has(tagOf(entry)) && kinds.has(looksOf(entry));
	}
}
export function looksOf(el: Element): string {
	return `${tagOf(el)} ${attr(el, "class") ?? ""}`;
}

const SILENT = new Set(["script", "style", "template", "noscript", "head", "link", "meta", "canvas", "datalist", "option", "optgroup"]);
/** "Name: Ana": a line of what one record says of itself, and no record. */
function isDetail(row: Element): boolean {
	const [first, ...rest] = isTag(row, "tr") ? childrenOf(row).filter((node): node is Element => typeOf(node) === 1) : [];
	return first !== undefined && tagOf(first) === "th" && rest.length > 0 && rest.every((cell) => tagOf(cell) === "td");
}
/** What a text is made of: a letter is no list of paragraphs. */
const FLOWING = new Set(["p", "br", "span", "b", "i", "em", "strong", "small", "a", "h1", "h2", "h3", "h4", "h5", "h6", "label", "pre"]);
const RECORD_TAGS = "tr, li, article, [role=\"row\"], [role=\"listitem\"], [role=\"article\"]";
/** Messages come and go beside a record. One that is inside a message is told by it all the same. (A name can be announced too: `aria-live`.) */
const LIVE = "output, [role=\"alert\"], [role=\"status\"], [role=\"log\"]";
const MADE_FIELDS = "[role=\"combobox\"], [role=\"textbox\"], [role=\"spinbutton\"]";
const TOOLS = "button, summary, [role=\"button\"], [role=\"tab\"], [role=\"menuitem\"], [role=\"option\"]";
/** Where a page writes which record something is for. */
const TELLING = /^(?:href|src|srcset|data|poster|action|formaction|onclick|alt|title|datetime|aria-label|row-id|d|points|r|data-.+)$/u;
/** A chart draws itself anew. */
const DRAWN = new Set(["d", "points", "r"]);
/** What a picture shows, for somebody who looks at a dialog. */
const SHOWN = new Set(["src", "srcset", "poster", "data", "alt"]);
/** Where a page keeps a picture's address until somebody scrolls to it. */
const LAZY = ["data-src", "data-lazy-src", "data-lazy", "data-original", "data-srcset"];
/** Of these, what says how it is drawn now, and what libraries keep for themselves. */
const PASSING = /^data-(?:[\w-]*index$|(?:state|open|closed|active|inactive|selected|checked|highlighted|hover|focus|focus-visible|focus-within|pressed|disabled|loading|loaded|visible|hidden|expanded|collapsed|dragging|index|orientation|side|align|status|theme|entering|leaving|enter|leave|transition|motion|placeholder|placeholder-shown|scroll|size|style)$|(?:test|testid|cy|qa|radix|headlessui|reach|react|rbd|rfd|dnd|aos|sonner|vaul|cmdk|slot|swipe)(?:-|$)|(?:v|n|s)-|testid|agent-)/u;
/** What a page's script notes of how far it is with something. */
const STATE = /^(?:true|false|yes|no|on|off|loaded|loading|lazy|eager|error|open|opened|closed|active|inactive|visible|hidden|shown|idle|pending|ready|done|entered|entering|exited|exiting|initial|animated)$/iu;
const ADDRESSES = new Set(["src", "srcset", "poster", "data", "href"]);
const SIGNED = /[?&](?:x-amz-signature|x-goog-signature|signature|sig)=/iu;
const SIGNING = /^(?:x-(?:amz|goog|oss|cos)-.*|signature|sig|policy|key-pair-id|expires|awsaccesskeyid|googleaccessid|se|sp|sv|sr|st|spr|skoid|sktid|skt|ske|sks|skv)=/iu;
const MOMENT = /^(?:_|t|ts|cb|v|time|timestamp)=1[6-9]\d{8}(?:\d{3})?$/iu;
/** An address as it is the next time too: storages sign one anew with each answer of the server, and that of a picture can have the time in it. */
function unsigned(address: string, isMedia: boolean): string {
	const at = address.indexOf("?");
	if (at < 0 || address.startsWith("data:")) return address;
	const isSigned = SIGNED.test(address);
	return address.slice(0, at + 1) + address.slice(at + 1).split("&").filter((part) => !(isMedia && MOMENT.test(part)) && !(isSigned && SIGNING.test(part))).join("&");
}
/** Counted by a library, and new each time the page is drawn: `:r5:`, `_r_5_`. */
const COUNTED = /[:«]r[\da-z]*[:»]|^_r_[\da-z]+_$/iu;
/** The same as whole ids of elements. What a page writes in `data-file-id="mui-5"` is its own. */
const GENERATED = /^(?:radix|headlessui|react-aria|mui|ember|ext-gen)-?[\d:«_]/iu;
/** Of no record, and new with each load of the page. */
const FORM_TOKEN = /csrf|token|nonce|verif|authenticity|viewstate|^__/iu;
/** What one element holds. */
export class Held {
	/** All of it. */
	readonly all = new Sum();
	/** Without what fields hold, sums and counts: what stays while a form is filled in, and while other records come and go. */
	readonly steady = new Sum();
	/** The sums in it alone: what somebody pays. */
	readonly amounts = new Bag();
	/** `steady` without the rows and entries in it: what stands beside a list, its title above all. */
	readonly frame = new Sum();
	/** The same with numbers that stand alone. Right beside a list one can be its name; further out it is a figure. */
	readonly named = new Sum();
	/** All its words, numbers too, and its pictures, but not what fields hold: what somebody sees in a dialog. */
	readonly read = new Sum();
	/** What its fields hold: a line of an order can stand under a name that was typed in. */
	readonly typed = new Sum();
	/** What its own attributes say, without what is in it. */
	readonly own = {all: new Sum(), frame: new Sum()};
	/** What it announces: messages come and go, and yet one can be all that says what a button is for. */
	readonly live = new Sum();
	/** How many things are in `all`. */
	count = 0;
	/** How many of them say something: words, links, ticks and values. What a button is called doesn't. */
	says = 0;
	/** The length of its words. */
	size = 0;
	/** The fields to type or choose in. */
	fields = 0;

	mark(name: string, value: string, steady = true): void {
		const text = `${name}=${value}`;
		this.all.say(text);
		this.own.all.say(text);
		if (steady) this.own.frame.say(text);
		if (steady) for (const sum of [this.steady, this.frame, this.named]) sum.say(text);
		if (SHOWN.has(name)) this.read.say(text);
		this.count += 1;
	}
	word(text: string, steady = true): void {
		this.all.say(text);
		this.count += 1;
		this.size += text.length;
		if (/[\p{L}\p{N}]/u.test(text)) this.says += 1;
		if (!steady) {
			this.typed.say(text);
			return;
		}
		this.read.say(text);
		const rest = withoutCounts(text);
		if (rest) {
			this.steady.say(rest);
			this.frame.say(rest);
		}
		const name = withoutCounts(text, true);
		if (name) this.named.say(name);
		for (const amount of text.match(AMOUNT) ?? []) this.amounts.say(amount);
	}
	/** `inner` is private: it counts, but never comes to the same as the same words where everybody can read them. Else a guess could be tried. */
	add(inner: Held, hidden = false, entry = false): void {
		if (hidden) {
			this.all.say(`private ${inner.all}`);
			this.steady.say(`private ${inner.steady}`);
			if (!entry) for (const [sum, other] of [[this.frame, inner.frame], [this.named, inner.named]] as const) sum.say(`private ${other}`);
		} else {
			this.all.add(inner.all);
			this.steady.add(inner.steady);
			if (!entry) {
				this.frame.add(inner.frame);
				this.named.add(inner.named);
			}
		}
		this.read.add(inner.read);
		this.typed.add(inner.typed);
		this.amounts.add(inner.amounts);
		this.live.add(inner.live);
		this.count += inner.count;
		this.says += inner.says;
		this.size += inner.size;
		this.fields += inner.fields;
	}
}

/** Of one reading: an element is looked at once, whatever asks. */
export class Holdings {
	private readonly known = new Map<Element, Held>();
	private readonly staying = {all: new Map<Element, Sum>(), frame: new Map<Element, Sum>()};
	private readonly now = performance.now() / 1000;

	/** `foreign`: the chat, its panel and the SDK's own: none of it is the page's. */
	constructor(private readonly foreign: (el: Element) => boolean, private readonly clocks: Clocks, private readonly feeds: Feeds, private readonly isPrivate: (el: Element) => boolean = () => false) {}

	of(el: Element): Held {
		let held = this.known.get(el);
		if (!held) this.known.set(el, held = this.read(el));
		return held;
	}

	/** What stands in it before its first field: people call a row they fill in by that. */
	titleOf(el: Element): Held {
		const title = new Held();
		const until = (box: Element): boolean => childrenOf(box).some((node) => {
			if (typeOf(node) !== 1 || !this.of(node as Element).fields) {
				this.take(title, node);
				return false;
			}
			return this.isField(node as Element) || until(node as Element);
		});
		until(el);
		return title;
	}

	/** What stands in it beside those that `leaveOut` names. */
	beside(el: Element, leaveOut: (child: Element) => boolean): Held {
		const held = new Held();
		for (const node of childrenOf(el)) if (typeOf(node) !== 1 || !leaveOut(node as Element)) this.take(held, node);
		return held;
	}

	/** The sums that stand in an element, for who pays. Those of a feed too: none is left out. */
	amountsIn(el: Element): string {
		return this.of(el).amounts.toString();
	}

	/** `frame` of {@link beside}, without the entries of lists that go on by themselves. */
	frameBeside(el: Element, leaveOut: (child: Element) => boolean, which: "all" | "frame" = "frame"): Sum {
		const sum = new Sum();
		const nodes = childrenOf(el);
		for (const node of nodes) {
			const child = typeOf(node) === 1 ? node as Element : null;
			if (child && (leaveOut(child) || (which === "frame" && is(child, RECORD_TAGS) && !isDetail(child)) || is(child, LIVE) || this.feeds.passes(el, child))) continue;
			if (child && !FLOWING.has(tagOf(child)) && !this.isPrivate(child) && !this.isField(child) && !is(child, TOOLS)) sum.add(this.stays(child, which));
			else {
				const held = new Held();
				this.take(held, node);
				sum.add(held[which]);
			}
		}
		return sum;
	}
	/** `which` of an element, without the entries of lists that go on by themselves. */
	stays(el: Element, which: "all" | "frame"): Sum {
		const known = this.staying[which];
		let sum = known.get(el);
		if (!sum) {
			known.set(el, sum = new Sum());
			if (SILENT.has(tagOf(el)) || this.foreign(el)) return sum;
			sum.add(this.of(el).own[which]);
			sum.add(this.frameBeside(el, () => false, which));
		}
		return sum;
	}

	private take(held: Held, node: Node, steady = true): void {
		const type = typeOf(node);
		if (type === 1) {
			const inner = this.of(node as Element);
			if (is(node as Element, LIVE)) held.live.add(inner.all);
			else held.add(inner, inner.count > 0 && this.isPrivate(node as Element), is(node as Element, RECORD_TAGS));
		} else if (type === 3) {
			const said = (node.nodeValue ?? "").replace(/\s+/gu, " ").trim();
			// Of a clock only its time runs on. "Ana Souza, 0:59" is still about her.
			const text = said && (this.clocks.runs(node, said, this.now) ? said.replace(/[\d:]+/gu, "") : withoutNow(withoutAgo(said))).trim();
			if (text) held.word(text, steady);
		}
	}

	/** Whether `node` says how time goes by. */
	isClock(node: Node): boolean {
		return this.clocks.runs(node, (node.nodeValue ?? "").replace(/\s+/gu, " ").trim(), this.now);
	}

	private isField(el: Element): boolean {
		if (isTag(el, "input")) return isFieldRole(inferRole(el)) && el.type !== "hidden" && el.type !== "checkbox" && el.type !== "radio";
		// One made of other elements says its choice as its words. The frame of a real field is none.
		return isTag(el, "select") || isTag(el, "textarea") || is(el, "[contenteditable]:not([contenteditable=\"false\"])") || (is(el, MADE_FIELDS) && !first(el, "input, select, textarea"));
	}

	private read(el: Element): Held {
		const held = new Held();
		if (SILENT.has(tagOf(el)) || this.foreign(el)) return held;
		const attributes = attributesOf(el);
		const lazy = is(el, "img, source, iframe, video") ? LAZY.map((name) => attr(el, name)).find(Boolean) : undefined;
		if (lazy) held.mark("src", unsigned(lazy, true));
		for (let i = 0; i < attributes.length; i += 1) {
			const {name, value} = attributes[i]!;
			// The same picture, before and after it was scrolled to.
			if (!value || (lazy && (name === "src" || name === "srcset" || LAZY.includes(name)))) continue;
			if (TELLING.test(name) && !PASSING.test(name) && !COUNTED.test(value) && !(name.startsWith("data-") && STATE.test(value))) held.mark(name, ADDRESSES.has(name) ? unsigned(value, name !== "href") : value, !DRAWN.has(name));
			else if (name === "style" && value.includes("url(")) held.mark(name, /url\([^)]*\)/u.exec(value)?.[0] ?? "");
			else if (name === "id" && /\d/u.test(value) && !COUNTED.test(value) && !GENERATED.test(value) && is(el, RECORD_TAGS)) held.mark(name, value);
		}
		const named = (attr(el, "aria-label") ?? attr(el, "alt") ?? "").trim() !== "";
		if (this.isField(el)) {
			held.fields = 1;
			// What a password field holds is nobody's to look at, not even so.
			const value = isSecretElement(el) || isSecretName(...["name", "id", "placeholder", "aria-label"].map((name) => attr(el, name) ?? "")) ? "" : this.valueOf(el);
			if (value) held.word(value, false);
			return held;
		}
		if (isTag(el, "input")) {
			const own = attr(el, "value") ?? "";
			if (el.type === "hidden" ? el.value && el.value.length <= 64 && !FORM_TOKEN.test(el.name) : own && own !== "on") held.mark("value", el.type === "hidden" ? el.value : own);
			return held;
		}
		if (isTag(el, "button") && attr(el, "value")) held.mark("value", el.value);
		for (const node of childrenOf(el)) this.take(held, node);
		if (is(el, TOOLS)) held.says = 0;
		else if (isTag(el, "a") || attr(el, "role") === "link") held.says = held.says || named ? 1 : 0;
		else if (named && !held.says) held.says = 1;
		return held;
	}

	private valueOf(el: Element): string {
		if (isTag(el, "select")) return Array.from(el.selectedOptions).map((option) => option.label).join(", ");
		return isTag(el, "input") || isTag(el, "textarea") ? el.value : textOf(el).replace(/\s+/gu, " ").trim();
	}
}
