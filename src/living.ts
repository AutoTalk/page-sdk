/**
 * What a page does by itself, while nobody touches it: clocks run on, messages come into a chat, a carousel turns. It is noticed as it happens,
 * so that a reading knows what to leave out of a record from the start.
 */
import {Clocks, Feeds, looksOf} from "./holdings.js";
import {isInPage, nodesIn, parentOf, typeOf} from "./nodes.js";

/** What follows this soon on a press or a key may be done by it: another customer's details have other lines. */
const TOUCHED_MS = 1500;
const TOUCHES = ["pointerdown", "keydown", "input", "change"];
/** One arrival is no feed: a page that puts its content in the place of "Loading…" does that too. So many entries of one look have to stay, and so many come. */
const FEED_STAYS = 3;
const FEED_COMES = 3;
/** What is drawn in several steps comes once. */
const APART_MS = 300;
/** The cards of a page can come one after another too, but it is done with that by then. */
const FEED_LASTS_MS = 8000;
/** More at once is a page being drawn anew, and has to cost next to nothing. */
const MOST_TEXTS = 300;
const MOST_BOXES = 30;

export class Living {
	readonly clocks = new Clocks();
	readonly feeds = new Feeds();
	private touched = -Infinity;
	private readonly coming = new WeakMap<Element, Map<string, {times: number; at: number; since: number}>>();

	watch(doc: Document): () => void {
		const onTouch = () => { this.touched = performance.now(); };
		const observer = new MutationObserver((records) => this.see(records));
		for (const type of TOUCHES) doc.addEventListener(type, onTouch, true);
		observer.observe(doc, {subtree: true, childList: true, characterData: true});
		return () => {
			observer.disconnect();
			for (const type of TOUCHES) doc.removeEventListener(type, onTouch, true);
		};
	}

	passes(node: Node, box?: Element): boolean {
		if (typeOf(node) === 3) return this.clocks.knows(node, box);
		return box !== undefined && this.feeds.passes(box, node as Element);
	}

	private see(records: readonly MutationRecord[]): void {
		const now = performance.now();
		const boxes = new Map<Element, {came: Set<Node>; went: Set<Node>}>();
		let looked = 0;
		for (const {type, target, addedNodes, removedNodes} of records) {
			for (const node of type === "characterData" ? [target] : addedNodes) {
				if (typeOf(node) !== 3 || looked >= MOST_TEXTS) continue;
				looked += 1;
				const text = (node.nodeValue ?? "").replace(/\s+/gu, " ").trim();
				if (text && text.length < 80) this.clocks.runs(node, text, now / 1000);
			}
			if (type !== "childList" || typeOf(target) !== 1) continue;
			const box = boxes.get(target as Element) ?? {came: new Set(), went: new Set()};
			boxes.set(target as Element, box);
			addedNodes.forEach((node) => box.came.add(node));
			removedNodes.forEach((node) => box.went.add(node));
		}
		if (now - this.touched < TOUCHED_MS || boxes.size > MOST_BOXES) return;
		// The entries in which something else changed as well: then it is something else that is shown there now.
		const changed = new Map([...boxes.keys()].map((box) => [box, new Set<Node>()]));
		const climbed = new Set<Node>();
		for (const {target} of records) {
			for (let node: Node | null = target; node && !climbed.has(node); node = parentOf(node)) {
				climbed.add(node);
				const parent = parentOf(node);
				if (parent) changed.get(parent)?.add(node);
			}
		}
		for (const [box, {came, went}] of boxes) {
			const passed = [...new Set([...came, ...went])].filter((node): node is Element => typeOf(node) === 1);
			if (!passed.length || !isInPage(box)) continue;
			const stayed = nodesIn(box).filter((node): node is Element => typeOf(node) === 1 && !came.has(node));
			if (stayed.length < FEED_STAYS || stayed.some((entry) => changed.get(box)!.has(entry))) continue;
			const coming = this.coming.get(box) ?? new Map<string, {times: number; at: number; since: number}>();
			this.coming.set(box, coming);
			for (const look of new Set(passed.map(looksOf))) {
				if (stayed.filter((entry) => looksOf(entry) === look).length < FEED_STAYS) continue;
				const {times, at, since} = coming.get(look) ?? {times: 0, at: -Infinity, since: now};
				if (now - at < APART_MS) continue;
				coming.set(look, {times: times + 1, at: now, since});
				if (times + 1 >= FEED_COMES && now - since >= FEED_LASTS_MS) this.feeds.learn(box, look);
			}
		}
	}
}
