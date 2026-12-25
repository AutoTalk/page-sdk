/**
 * What a menu or a dialog was opened from. A page draws those at its end, far from the row whose button opened them, and "Delete" in
 * one says nothing of whose. So the last press is remembered with the record that stood around it, and what opens right after belongs
 * to that. Only when that is sure: a card that names another record is worse than one that names none. The page's markup is not asked,
 * because every row can claim one menu, and so can a comment somebody wrote.
 */
import {childrenOf, isShown} from "./dom.js";
import {Sum} from "./holdings.js";
import type {PageAsks} from "./protocol.js";
import {all, contains, focusedOf, is, isInPage, nearest, parentOf, styleOf, tagOf, typeOf, upFrom} from "./nodes.js";
import {randomToken} from "./tab.js";

export interface Opened {
	/** All that tells that record from others, as a number; one of its own when nobody can say which it is. */
	sign: string;
	/** What a card says of it. Empty where no record stood around it, or nobody can say which. */
	words: string;
}
interface Heard {
	word: AskWord | null;
	at: number;
	opened: boolean;
}
/** An open layer: whose it is, and the layer whose entry or button opened it. */
interface Known {
	opened: Opened;
	from: Element | null;
	/** What it held when something in it was last pressed. */
	held: string | null;
	/** Whether one button is known to have opened it, and nothing since can have changed what it shows. */
	sure: boolean;
	/** The settings around every button that can have opened or changed it. A doubt between them takes none away: the strictest counts. */
	words: ReadonlySet<AskWord>;
}
/** What the page's code says of asking first around a button. `app`: it stands in no area, so only the whole app's word counts. */
export type AskWord = PageAsks | "app";
/** What is known of the buttons that can have opened a layer. */
export type LayerAsks = Pick<Known, "sure" | "words">;
interface Press {
	el: Element;
	at: number;
	/** The layers it was in, from the inside out. */
	within: readonly Element[];
	/** The others that were open. */
	beside: Set<Element>;
	opened: Opened | null;
	/** Whether the chat was to be seen, when it counted as a turn. */
	chat: boolean | null;
	/** It was taken for one that only opens the chat, or puts it aside. */
	undone: boolean;
	/** The click that ends it was there, or it was nothing but a click. */
	ended: boolean;
	/** Something opened since, it closed a dialog, or nothing was there to press: nothing more is waited for. */
	done: boolean;
}

/** What a page lays over itself, and takes away again. */
export const LAYERS = "dialog[open], [role=\"dialog\"], [role=\"alertdialog\"], [role=\"menu\"], [role=\"listbox\"], [data-radix-popper-content-wrapper]";
const MENUS = "[role=\"menu\"], [role=\"listbox\"], [data-radix-popper-content-wrapper]";
const CONTROLS = "button, a, summary, input, select, [role=\"button\"], [role=\"menuitem\"], [role=\"option\"], [role=\"tab\"], [role=\"link\"], [role=\"checkbox\"], [role=\"radio\"], [role=\"switch\"], [aria-haspopup]";
const FIELDS = "input:not([type=\"button\"]):not([type=\"submit\"]):not([type=\"reset\"]):not([type=\"image\"]), select, textarea, [contenteditable], [role=\"textbox\"]";
const CHOICES = "select, input[type=\"checkbox\"], input[type=\"radio\"]";
/** What only opens a part that is folded. */
const FOLDS = "summary, button[aria-expanded]:not([aria-haspopup]), [role=\"button\"][aria-expanded]:not([aria-haspopup])";
const TYPED = "input:not([type=\"button\"]):not([type=\"submit\"]):not([type=\"reset\"]):not([type=\"image\"]):not([type=\"checkbox\"]):not([type=\"radio\"]), textarea, [contenteditable], [role=\"textbox\"]";
/** How soon a page shows what a click or a key chose. */
const ANSWERS_MS = 400;
const MOST_FIELDS = 200;
/** Older ones count as outside of every row. */
const KEPT_TURNS = 100;
/** They go about the page, and choose nothing in it. */
const IDLE_KEYS = /^(?:Tab|Escape|Shift|Control|Alt|AltGraph|Meta|CapsLock|Home|End|F\d+)$/u;
const OWN = "[data-agent-control-bar], autotalk-page-outline";
/** When to look what a press opened: some draw it at once, some first ask a server. Later than that nobody knows. */
const LOOKS_MS = [0, 100, 400, 550, 1000];
const OPENS_WITHIN_MS = 1100;
/** What a press opens can come this late. It belongs to nobody then, but neither to the one that was pressed after that. */
const LATE_MS = 4000;
/** Which area a layer belongs to is doubted for longer: a slow server's answer may still be that of an earlier press. */
const ASKS_LATE_MS = 10_000;
/** A chat that comes later than this came by itself. */
const CHAT_OPENS_MS = 600;
const OPENING_KEYS = new Set(["Enter", " ", "ContextMenu"]);
/** They open a menu, or bring the next one in a dialog, but in a field to type in they only move about. */
const MOVING_KEYS = new Set(["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "PageDown", "PageUp"]);

export interface OpenersOptions {
	doc: Document;
	/** What stands around something that is pressed. */
	tellOf: (el: Element) => Opened;
	/** What the page's code says of asking first, around something that is pressed. */
	asksOf: (el: Element) => AskWord;
	/** All that is written in a layer, as a number. */
	heldBy: (layer: Element) => string;
	/** The chat, its panel and the SDK's own. */
	isForeign: (el: Element) => boolean;
	/** Whether one of those stands in it. */
	holdsForeign: (el: Element) => boolean;
	isChatShown: () => boolean;
	/** Whether a text or an entry of `box` is one that the page changes by itself: a clock, a feed. */
	passes: (node: Node, box?: Element) => boolean;
}

const UNKNOWN: LayerAsks = {sure: false, words: new Set()};
/** "Copy" and "select all": whose a dialog is stays as it was. */
function isCopying({key, ctrlKey, metaKey, altKey}: KeyboardEvent): boolean {
	return (ctrlKey || metaKey) && !altKey && /^[ac]$/iu.test(key);
}
/** Whether pressing `el` can make the page show something else: a button, a tab, whatever has the hand over it. */
function isChoosing(el: Element): boolean {
	return !is(el, FIELDS) && !nearest(el, "label") && !is(el, FOLDS) && (is(el, CONTROLS) || styleOf(el)?.cursor === "pointer");
}
function isPressing({key}: KeyboardEvent, target: Element): boolean {
	return OPENING_KEYS.has(key) || (MOVING_KEYS.has(key) && (!is(target, "input, textarea, [contenteditable]") || is(target, "[aria-haspopup], [role=\"combobox\"]")));
}

export class Openers {
	/** The layers that are open. */
	private readonly by = new Map<Element, Known>();
	private presses: Press[] = [];
	/** The presses of the last seconds, a key without a word, and whether something new was taken for what each opened. */
	private heard: Heard[] = [];
	/** The last of them all, however long ago. */
	private last: Heard | null = null;
	/** That one, when it is the agent's and its press may still come. */
	private byAgent: Heard | null = null;
	private readonly page = randomToken();
	private count = 0;
	private turns = 0;
	/** What the last of them stood in, the newest at the end. */
	private turned: Array<WeakSet<Element>> = [];
	private readonly awaited = new Set<() => void>();

	constructor(private readonly options: OpenersOptions) {}

	/** Follows what is pressed on the page, by the person or by the agent, until the answer is called. */
	watch(): () => void {
		const {doc} = this.options;
		// What is open already is of the page itself.
		for (const layer of all(doc, LAYERS)) if (isShown(layer)) this.by.set(layer, {opened: {sign: "", words: ""}, from: null, held: null, ...UNKNOWN});
		const timers = new Set<ReturnType<typeof setTimeout>>();
		const onPress = (event: Event) => {
			const [target] = event.composedPath();
			// A carousel's script that presses its own "Next" chooses nothing.
			if (!event.isTrusted && !this.acting) return;
			if (!(target instanceof Element)) return;
			if (event.type === "keydown" && !isPressing(event as KeyboardEvent, target)) {
				// "j" brings the next letter.
				if (!is(target, TYPED) && !this.options.isForeign(target) && !IDLE_KEYS.test((event as KeyboardEvent).key)) {
					this.look();
					// Nor can anybody tell what it changed in a layer that is open. Copying changes nothing.
					if (!isCopying(event as KeyboardEvent)) {
						this.hear(null);
						for (const known of this.by.values()) known.sure = false;
					}
					this.awaitAnswer(target, true);
				}
				return;
			}
			if (this.options.isForeign(target)) return;
			const el = nearest(target, CONTROLS) ?? target;
			// A click ends the press that began with the pointer: what it opened may be there already.
			const last = this.presses.at(-1);
			const ends = event.type === "click" && last?.el === el && !last.ended && Date.now() - last.at < 2000;
			if (!isChoosing(el)) this.awaitAnswer(target, event.type === "keydown");
			if (!ends) this.press(el);
			const press = this.presses.at(-1)!;
			press.ended ||= event.type === "click";
			// A button counts by itself. That the page answers says that it did more than open the chat, or put it aside.
			if (isChoosing(el)) this.awaitAnswer(target, event.type === "keydown", press);
			if (ends) return;
			for (const ms of LOOKS_MS) {
				const timer = setTimeout(() => {
					timers.delete(timer);
					this.look();
				}, ms);
				timers.add(timer);
			}
		};
		// Choosing and ticking can say what a button is for: "Delete selected". Typing doesn't.
		const onChange = (event: Event) => {
			const [target] = event.composedPath();
			if (target instanceof Element && is(target, CHOICES) && !this.options.isForeign(target)) this.take(target);
		};
		const events = ["pointerdown", "keydown", "click"];
		for (const type of events) doc.addEventListener(type, onPress, true);
		doc.addEventListener("change", onChange, true);
		return () => {
			doc.removeEventListener("change", onChange, true);
			for (const type of events) doc.removeEventListener(type, onPress, true);
			timers.forEach(clearTimeout);
		};
	}

	private fieldsHeld(): string {
		const held = new Sum();
		for (const field of all(this.options.doc, "input, textarea, select").slice(0, MOST_FIELDS)) held.say(`${(field as HTMLInputElement).value} ${(field as HTMLInputElement).checked}`);
		return held.toString();
	}

	/**
	 * A row can be chosen by a click that nothing announces: no button, and no hand over it. That it, or one beside it, is drawn another way right after,
	 * or that the page says something else, is all there is to go by. A key can choose one anywhere.
	 */
	private awaitAnswer(target: Element, byKey: boolean, press?: Press): void {
		if (nearest(target, `${TYPED}, label, ${FOLDS}`) || (!byKey && is(target, "html, body, main"))) return;
		const {doc, isForeign, holdsForeign, passes} = this.options;
		const turns = this.turns;
		const take = () => {
			if (!press) {
				if (this.turns === turns) this.take(target);
				return;
			}
			if (press.undone) this.take(target);
			Object.assign(press, {undone: false, chat: null});
		};
		// What was left by this shows that too.
		const left = [...upFrom(focusedOf(doc) ?? target)].slice(0, 4).at(-1);
		const isLeft = (el: Element) => left !== undefined && !contains(left, target) && contains(left, el);
		const isNear = (el: Element) => {
			const list = parentOf(el);
			return !is(el, "html, body, main") && (contains(el, target) || (list !== null && contains(list, target) && [...childrenOf(list)].some((other) => contains(other, target) && typeOf(other) === 1 && tagOf(other as Element) === tagOf(el))));
		};
		const answers = ({type, target: at, attributeName, addedNodes, removedNodes}: MutationRecord) => {
			const el = typeOf(at) === 1 ? at as Element : parentOf(at);
			if (!el || isForeign(el) || isLeft(el) || passes(at)) return false;
			// The button that opens the chat shows another icon then, and the panel around the chat is drawn another way.
			if (press && (contains(press.el, el) || (type === "attributes" && holdsForeign(el)))) return false;
			if (type === "attributes") return byKey ? attributeName !== "style" || isNear(el) : isNear(el);
			// The SDK's own bar, and what goes on by itself, come and go too.
			const nodes = [...addedNodes, ...removedNodes];
			return type === "characterData" || nodes.some((node) => typeOf(node) === 1 ? !isForeign(node as Element) && !(press && holdsForeign(node as Element)) && !is(node as Element, OWN) && !passes(node, el) : typeOf(node) === 3 && !passes(node, el));
		};
		const observer = new MutationObserver((records) => {
			if (!records.some(answers)) return;
			observer.disconnect();
			take();
		});
		observer.observe(doc, {subtree: true, childList: true, attributes: true, characterData: true});
		// What a field holds is no part of the page that can be followed: another customer's name may be all that shows.
		const held = byKey ? "" : this.fieldsHeld();
		const check = () => {
			if (!byKey && this.fieldsHeld() !== held) take();
		};
		this.awaited.add(check);
		setTimeout(() => {
			observer.disconnect();
			check();
			this.awaited.delete(check);
		}, ANSWERS_MS);
	}

	/** Whether what is pressed now is pressed by the agent. Pages press their own buttons too. */
	acting = false;

	/**
	 * Another one each time that something was pressed, chosen or ticked on the page: what a button is for that no record tells apart can be
	 * another by then, the letter it is under, the customer that is chosen. Typing, and opening a part to look at it, are nothing else.
	 */
	get turn(): string {
		for (const check of this.awaited) check();
		return this.turns ? `${this.page}:${this.turns}` : "";
	}

	/** Another one each time that this happened outside `rows`: a row says which app it is, and not of which store, that is chosen at the top of the page. */
	turnOutside(rows: readonly Element[]): string {
		const {turn} = this;
		const inside = this.turned.filter((within) => rows.some((row) => within.has(row))).length;
		return turn && this.turns > inside ? `${this.page}:${this.turns - inside}` : "";
	}
	private take(at: Element): void {
		this.turns += 1;
		this.turned = [...this.turned.slice(1 - KEPT_TURNS), new WeakSet(upFrom(at))];
	}

	/** Whose a layer is. */
	of(layer: Element): Opened | null {
		this.look();
		const known = this.by.get(layer);
		if (!known) return null;
		// "Next" in a dialog can show another record in it.
		if (known.held !== null && known.held !== this.options.heldBy(layer)) Object.assign(known, {opened: this.unsure(), held: null});
		return known.opened;
	}

	/** What is asked first in a layer, by the area whose button opened it. Another record in it changes nothing of that. */
	asks(layer: Element): LayerAsks {
		this.look();
		return this.by.get(layer) ?? UNKNOWN;
	}
	/** Whether any open layer has the word of an area: that one may be gone from the page by now. */
	get knowAsks(): boolean {
		return [...this.by.values()].some(({words}) => [...words].some((word) => word !== "app"));
	}
	/**
	 * The agent is about to use `el`, or something without one. A choice, a text and a handler of the page's own can open or change a layer too, with no
	 * press to be seen.
	 */
	used(el: Element | null): void {
		this.look();
		const word = el ? this.options.asksOf(el) : "app";
		// In its turn, like a press: the one before it is not the last any more.
		this.hear(word);
		this.byAgent = this.last;
		for (const [layer, known] of this.by) if (!known.words.has(word) && !(el && contains(layer, el))) Object.assign(known, {sure: false, words: new Set([...known.words, word])});
	}
	private hear(word: AskWord | null): void {
		// The press that the agent makes for what it uses is that same use.
		const {byAgent} = this;
		this.byAgent = null;
		if (byAgent && byAgent === this.last && !byAgent.opened && byAgent.word === word && Date.now() - byAgent.at < 100) return;
		this.last = {word, at: Date.now(), opened: false};
		this.heard.push(this.last);
	}
	private wordsLately(): AskWord[] {
		return this.heard.map(({word}) => word).filter((word) => word !== null);
	}

	private unsure(): Opened {
		return {sign: `${this.page}:${this.count += 1}`, words: ""};
	}

	private press(el: Element): void {
		// Whatever is open by now, this press didn't open.
		this.look();
		const within: Element[] = [];
		for (let layer = [...upFrom(el)].find((box) => is(box, LAYERS)); layer && !within.includes(layer); layer = this.by.get(layer)?.from ?? undefined) within.push(layer);
		for (const layer of within) {
			const known = this.by.get(layer);
			if (known) known.held = this.options.heldBy(layer);
		}
		// A menu that lets nothing else be pressed takes the end of its own click from it: that lands on the page itself.
		if (!is(el, "html, body")) this.hear(this.options.asksOf(el));
		const beside = new Set(all(this.options.doc, LAYERS).filter((layer) => !within.includes(layer) && isShown(layer)));
		const turns = isChoosing(el);
		this.presses.push({el, at: Date.now(), within, beside, opened: within[0] ? this.by.get(within[0])?.opened ?? this.unsure() : null, chat: turns ? this.options.isChatShown() : null, done: !turns, undone: false, ended: false});
		// Told at once: the list can be drawn anew before anything opens.
		this.presses.at(-1)!.opened ??= this.options.tellOf(el);
		if (turns) this.take(el);
	}

	private look(): void {
		// The last one is kept for the click that ends it.
		this.presses = this.presses.filter(({at}, i, all_) => i === all_.length - 1 || Date.now() - at <= LATE_MS);
		this.heard = this.heard.filter(({at}) => Date.now() - at <= ASKS_LATE_MS);
		const recent = this.presses.filter(({at}) => Date.now() - at <= OPENS_WITHIN_MS);
		// The button that opens the chat, or puts it aside, changes nothing on the page.
		const last = recent.at(-1);
		if (last && last.chat !== null && Date.now() - last.at <= CHAT_OPENS_MS && last.chat !== this.options.isChatShown()) {
			last.chat = null;
			last.undone = true;
			this.turns -= 1;
			this.turned.pop();
		}
		/** Around the buttons of those that went as others came: "Loading" gives way to what was waited for. */
		const gone = new Set<AskWord>();
		// One that was closed can open again, for another record: a `<dialog>` is the same element each time.
		for (const [layer, {words}] of this.by) {
			if (isInPage(layer) && is(layer, LAYERS) && isShown(layer)) continue;
			words.forEach((word) => gone.add(word));
			this.by.delete(layer);
			for (const {beside} of recent) beside.delete(layer);
			// "Keep" is done with that. An entry of a menu closes it too, and what it does may still come.
			if (!is(layer, MENUS)) for (const press of this.presses) press.done ||= press.within.includes(layer);
		}
		let opened: Pick<Known, "opened" | "sure" | "words"> | undefined;
		for (const layer of all(this.options.doc, LAYERS)) {
			if (!isShown(layer)) continue;
			const passed = recent.filter(({beside}) => beside.has(layer));
			if (!this.by.has(layer)) {
				opened ??= {opened: this.openedBy(recent), ...this.asksOfNew(gone)};
				// What another press opens may still come.
				if (recent.length) recent.at(-1)!.done = true;
				this.by.set(layer, {...opened, from: recent.at(-1)?.within[0] ?? null, held: null});
			} else if (passed.length) {
				// Something else was pressed, and it is still there: a panel beside a list may show the next record by now.
				const before = this.by.get(layer)!;
				const sure = before.sure && [...this.heard.filter((press) => !press.opened), ...(this.last ? [this.last] : [])].every(({word}) => word !== null && before.words.has(word));
				this.by.set(layer, {opened: this.unsure(), from: null, held: null, sure, words: sure ? before.words : new Set([...before.words, ...this.wordsLately()])});
				passed.forEach(({beside}) => beside.delete(layer));
			}
		}
	}

	/** What a layer that is new belongs to: to a press that nothing else could have been. */
	private openedBy(recent: readonly Press[]): Opened {
		const last = recent.at(-1)?.opened;
		const others = this.presses.filter((press) => recent.includes(press) || !press.done);
		return last && others.every(({opened}) => opened?.sign === last.sign) ? last : this.unsure();
	}
	/**
	 * Only of a press a moment ago: later, a timer, the server or the page's own code may have opened it. And only where no other of the last
	 * seconds says something else: a slow server's answer may still be that one's. In doubt it is of all of those.
	 */
	private asksOfNew(gone: ReadonlySet<AskWord>): LayerAsks {
		const {last} = this;
		const isRecent = last !== null && Date.now() - last.at <= OPENS_WITHIN_MS;
		const sure = isRecent && last.word !== null && this.heard.every(({word, opened}) => opened || word === last.word) && [...gone].every((word) => word === last.word);
		// It opened this. What an earlier one opens may still come.
		if (isRecent) last.opened = true;
		return {sure, words: new Set(sure && last.word !== null ? [last.word] : [...gone, ...this.wordsLately()])};
	}
}
