import {randomToken} from "./tab.js";

interface Lease {
	els: ReadonlyArray<WeakRef<Element>>;
	/** 0 while nothing ever looked like it: then its id is made of what it is alone, and outlives a new drawing and a reload. */
	number: number;
}
/** Things that looked alike at some time, at most: a page can go on for days. */
const KEPT = 2000;

/**
 * Tells apart what nothing on the page tells apart: two payments of one person, one day and one sum. Their ids belong to the very
 * elements that stood there together. As soon as one goes, or another comes, they are all new: no old id can pass to the one that is
 * left. That lasts as long as the page: after a reload nobody can say which was which.
 */
export class Leases {
	private readonly page = randomToken();
	private count = 0;
	private readonly sets = new Map<string, Lease>();
	private readonly fields = new WeakMap<Element, string>();

	/** What to add to `key` for each of `els`, which all have it. */
	of(key: string, els: readonly Element[]): string[] {
		const before = this.sets.get(key);
		if (!before && els.length === 1) return [""];
		const same = before !== undefined && before.els.length === els.length && (els.length === 1 || before.els.every((ref, i) => ref.deref() === els[i]));
		if (!same) {
			this.sets.delete(key);
			this.sets.set(key, {els: els.map((el) => new WeakRef(el)), number: this.count += 1});
			for (const old of this.sets.keys()) {
				if (this.sets.size <= KEPT) break;
				this.sets.delete(old);
			}
		}
		const {number} = this.sets.get(key)!;
		return els.map((_el, i) => `${this.page}:${number}:${i}`);
	}

	/**
	 * The same for fields to type or choose in, which a form adds one after another while the first are being filled in: each keeps
	 * its own as long as its element is there. What else its row says is compared before it is used.
	 */
	ofFields(key: string, els: readonly Element[]): string[] {
		const known = els.map((el) => this.fields.get(el));
		return els.map((el, i) => {
			const mine = known[i];
			if (mine?.startsWith(`${key}\n`)) return mine.slice(key.length + 1);
			// The first one there, or one drawn anew in its place.
			const own = els.length === 1 ? "" : `${this.page}:${this.count += 1}`;
			this.fields.set(el, `${key}\n${own}`);
			return own;
		});
	}
}
