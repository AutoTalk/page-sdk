/**
 * `address`: a token that stands for the page's whole address. The snapshot's `route` drops the query and the fragment,
 * because they can hold what must not leave the page (a reset token, a search), yet `/order?id=5` and `/order?id=6` are
 * different screens. So it is a real one-way hash, SHA-256 (FIPS 180-4), salted with a random value that never leaves the
 * tab: a short id or a name in the query could be guessed from the token by whoever knew the salt. `crypto.subtle` can't do it: it is asynchronous, and missing on plain http pages.
 */
const PRIMES: number[] = [];
for (let n = 2; PRIMES.length < 64; n += 1) if (PRIMES.every((prime) => n % prime !== 0)) PRIMES.push(n);
/** The first 32 bits of the fraction of a root: where SHA-256 takes its constants from. */
const fraction = (root: number) => ((root % 1) * 2 ** 32) | 0;
const START = PRIMES.slice(0, 8).map((prime) => fraction(Math.sqrt(prime)));
const ROUNDS = PRIMES.map((prime) => fraction(Math.cbrt(prime)));

const rotate = (word: number, by: number) => (word >>> by) | (word << (32 - by));

export function sha256(text: string): Uint8Array {
	const bytes = new TextEncoder().encode(text);
	const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
	padded.set(bytes);
	padded[bytes.length] = 0x80;
	const view = new DataView(padded.buffer);
	view.setUint32(padded.length - 8, Math.floor(bytes.length / 2 ** 29));
	view.setUint32(padded.length - 4, bytes.length << 3);

	const hash = [...START];
	const words = new Int32Array(64);
	for (let block = 0; block < padded.length; block += 64) {
		for (let i = 0; i < 64; i += 1) {
			if (i < 16) {
				words[i] = view.getInt32(block + i * 4);
				continue;
			}
			const early = words[i - 15]!;
			const late = words[i - 2]!;
			words[i] = words[i - 16]! + words[i - 7]!
				+ (rotate(early, 7) ^ rotate(early, 18) ^ (early >>> 3))
				+ (rotate(late, 17) ^ rotate(late, 19) ^ (late >>> 10));
		}
		let [a, b, c, d, e, f, g, h] = hash as [number, number, number, number, number, number, number, number];
		for (let i = 0; i < 64; i += 1) {
			const first = (h + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + ((e & f) ^ (~e & g)) + ROUNDS[i]! + words[i]!) | 0;
			const second = ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
			[h, g, f, e, d, c, b, a] = [g, f, e, (d + first) | 0, c, b, a, (first + second) | 0];
		}
		[a, b, c, d, e, f, g, h].forEach((word, i) => {
			hash[i] = (hash[i]! + word) | 0;
		});
	}
	const out = new DataView(new ArrayBuffer(32));
	hash.forEach((word, i) => out.setInt32(i * 4, word));
	return new Uint8Array(out.buffer);
}

/** 43 characters of `[A-Za-z0-9_-]`: the same for the same address in the same tab. */
export function addressToken(salt: string, {pathname, search, hash}: Pick<Location, "pathname" | "search" | "hash">): string {
	return btoa(String.fromCharCode(...sha256(`${salt}\n${pathname}${search}${hash}`)))
		.replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
}
