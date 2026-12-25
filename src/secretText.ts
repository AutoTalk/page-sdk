/**
 * Keys and card numbers taken out of the page's text. It catches what somebody forgot to mark private; it can't know every
 * secret, so it never replaces the mark.
 */
export const HIDDEN = "[hidden]";

const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gu;
const JWT = /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{4,}/gu;
/** Keys that say whose they are. */
const NAMED_KEY = new RegExp([
	"\\b[spr]k_(?:live|test)_\\w{10,}", "\\bsk-[\\w-]{20,}", "\\bgh[pousr]_\\w{20,}", "\\bgithub_pat_\\w{20,}", "\\bglpat-[\\w-]{16,}", "\\bxox[a-z]-[\\w-]{10,}",
	"\\b(?:npm|hf|shpat|whsec|dop_v1)_\\w{20,}", "\\bpypi-[\\w-]{20,}", "\\bsq0[a-z]{3}-[\\w-]{20,}", "\\b(?:AKIA|ASIA)[A-Z0-9]{16}\\b", "\\bAIza[\\w-]{30,}",
	"\\bya29\\.[\\w-]{20,}", "\\bSG\\.[\\w-]{16,}\\.[\\w-]{16,}",
].join("|"), "gu");
/** `acme_…`: somebody's own keys, which only look random. Shorter ones are what payments and customers are numbered with. */
const PREFIXED_RUN = /\b[a-z][a-z0-9]{1,15}_([A-Za-z0-9_-]{28,})/gu;
const LONG_RUN = /[A-Za-z0-9+/_=-]{32,}/gu;
/** What databases number their records with: a UUID, or 24 hexadecimal digits. They open nothing by themselves. */
const PUBLIC_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{24,}/giu;
/** 13 to 19 digits, in groups or not, and none beside them: an invoice key or a bar code is longer. */
const DIGITS = /\d(?:[ .,-]?\d){12,}/gu;
/** The same in boxes side by side, none of which holds one. */
const BOXED = /(?:^|\| )\d{4}(?: [|·] \d{4,6}){2,3}(?= \||$)/gu;

/** How often neighbouring letters and digits change between small letters, capitals and digits. */
function changesIn(run: string): boolean[] {
	const kindOf = (char: string) => /[a-z]/u.test(char) ? 0 : /[A-Z]/u.test(char) ? 1 : /\d/u.test(char) ? 2 : null;
	const changes: boolean[] = [];
	for (let i = 1; i < run.length; i += 1) {
		const [before, now] = [kindOf(run[i - 1]!), kindOf(run[i]!)];
		if (before !== null && now !== null) changes.push(before !== now);
	}
	return changes;
}
const share = (changes: readonly boolean[]) => changes.filter(Boolean).length / Math.max(1, changes.length);

/**
 * Whether a run is a key. File names, slugs, dates and names in capitals are words and numbers: they change seldom from one
 * character to the next, and no word has numbers in the middle of it three times. A number alone is never a key.
 */
function isRandom(run: string): boolean {
	const left = run.replace(PUBLIC_ID, (id) => id.length === 24 || id.includes("-") ? "" : id);
	if (left.length < 20 || !/\d/u.test(left) || !/[A-Za-z]/u.test(left)) return false;
	if ((left.match(/[A-Za-z]\d+(?=[A-Za-z])/gu)?.length ?? 0) >= 3) return true;
	const changes = changesIn(left);
	if (share(changes) >= 0.4) return true;
	for (let i = 0; i + 16 <= changes.length; i += 1) if (share(changes.slice(i, i + 16)) >= 0.6) return true;
	return false;
}

/** Of an address only the segment that is the key goes. */
function hideRun(run: string): string {
	const parts = run.split("/");
	const hidden = parts.map((part) => isRandom(part) ? HIDDEN : part);
	return hidden.some((part, i) => part !== parts[i]) ? hidden.join("/") : isRandom(run) ? HIDDEN : run;
}

/** How the numbers of the common issuers start, and how long they are. */
const ISSUERS: ReadonlyArray<readonly [RegExp, readonly number[]]> = [
	[/^4/u, [13, 16, 19]],
	[/^(?:5[1-5]|2(?:22[1-9]|2[3-9]\d|[3-6]\d{2}|7[01]\d|720))/u, [16]],
	[/^(?:5041|5066|5067|509|6277|6362|6363|650|6516|6550)/u, [16]],
	[/^(?:606282|3841)/u, [13, 16, 19]],
	[/^3[47]/u, [15]],
	[/^(?:6011|64[4-9]|65)/u, [16, 17, 18, 19]],
	[/^3(?:0[0-5]|[68])/u, [14, 15, 16, 17, 18, 19]],
	[/^35(?:2[89]|[3-8]\d)/u, [16, 17, 18, 19]],
];

function isCard(shown: string): boolean {
	const digits = shown.replace(/\D/gu, "");
	if (!ISSUERS.some(([start, lengths]) => start.test(digits) && lengths.includes(digits.length))) return false;
	let sum = 0;
	for (let i = 0; i < digits.length; i += 1) {
		const digit = Number(digits[digits.length - 1 - i]);
		const counted = i % 2 ? digit * 2 : digit;
		sum += counted > 9 ? counted - 9 : counted;
	}
	return sum % 10 === 0;
}

/** Lowercase words without accents: `cardNumber`, `card_number` and "Card number" are one. */
export function plainWords(text: string): string {
	return text.replace(/([\p{Ll}\d])(\p{Lu})/gu, "$1 $2").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}
const SECRET_NAME = new RegExp(`(?:^| )(?:${[
	"cvv2?", "cvc2?", "cvn", "csc", "card ?number", "cc ?(?:number|num|csc|cvv|cvc)", "security code", "otp", "totp", "one ?time (?:code|password)", "verification code", "2fa code",
	"api ?key", "secret key", "secret access key", "client secret", "private key", "pass(?:word|wd|code|phrase)", "senha", "contrasena", "card pin", "pin do cartao", "pin de la tarjeta",
	"numero do cartao", "codigo de seguranca", "codigo de verificacao", "chave (?:secreta|privada|de api|da api)",
	"numero de (?:la )?tarjeta", "codigo de seguridad", "codigo de verificacion", "clave (?:secreta|privada|de api|de la api)",
].join("|")})(?: |$)`, "u");
/** Whether a field for card data, a code or a key gives itself away, on a page that doesn't say it the standard way (`autocomplete`). */
export function isSecretName(...names: readonly string[]): boolean {
	return names.some((name) => SECRET_NAME.test(plainWords(name)));
}

/** What takes no room and is never said: a key stays one with some of it inside. (A joiner between two emoji goes too: a small loss.) */
const UNSEEN = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]/gu;

export function hideSecrets(text: string): string {
	// Nothing shorter than a card number can be one of these.
	if (text.length < 13) return text;
	return text
		.replace(UNSEEN, "")
		.replace(PRIVATE_KEY, HIDDEN)
		.replace(JWT, HIDDEN)
		.replace(NAMED_KEY, HIDDEN)
		.replace(PREFIXED_RUN, (run, rest: string) => isRandom(rest) ? HIDDEN : run)
		.replace(LONG_RUN, hideRun)
		.replace(DIGITS, (shown) => /^[\d -]+$/u.test(shown) && isCard(shown) ? HIDDEN : shown);
}
/** The same for words that stand side by side, but in the rows of a table: there four numbers are four numbers. */
export function hideBoxed(text: string): string {
	return hideSecrets(text).replace(BOXED, (shown) => isCard(shown) ? shown.replace(/\d.*$/u, HIDDEN) : shown);
}
