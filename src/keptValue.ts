/**
 * Whether what a field holds after the page settled is still what was typed into it. A page may format a value; it may
 * not change it. The rule, for `asked` and `kept` with case, spaces and Unicode compatibility forms set aside:
 *
 * 1. Equal: kept.
 * 2. `asked` is a plain number (`1234`, `-5`, `12.50`, `12,50`) and `kept` reads as one, currency or unit around it
 *    allowed: kept only if it is the same number. `1234` may become `R$ 1.234,00`, never `12,34` (a mask that counts
 *    cents), and `12.50` never `1250`. A single mark before three digits can group or be the decimal one: either will do.
 *    A currency or percent sign typed with the number may go (`$25` kept as `25`), not turn into another one.
 * 3. A code of eight digits or more, written with brackets, `/`, or `-` before its last one to four digits (a phone, a postcode, a document number): the page
 *    may keep the digits alone.
 * 4. Anything else: the same letters and digits in the same order, and every sign that was typed still there. The page may
 *    add signs (`(11) 99999-8888`, `123.456.789-01`), not drop one: `10-20` that became `1020`, `C++` that became `C` and
 *    `1.5` that became `15` are other values.
 *
 * In doubt it says no: the agent then looks again, which costs less than believing a wrong value was accepted.
 */
export function keepsValue(asked: string, kept: string): boolean {
	const wanted = plain(asked);
	const held = plain(kept);
	if (wanted === held) return true;
	// A leading zero makes it a code (a postcode, say), not a number.
	const number = /^(-?)(?:r\$|us\$|\p{Sc})?((?:0|[1-9]\d*))(?:[.,](\d+))?%?$/u.exec(wanted);
	if (number && signsOf(held).every((sign) => signsOf(wanted).includes(sign) || !signsOf(wanted).length)) {
		const readings = numbersIn(held);
		if (readings.length) return readings.includes(canonical(`${number[1]!}${number[2]!}`, number[3]));
	}
	if (/^\+?[\d(][\d()./-]*$/u.test(wanted) && /[/()]|-\d{1,4}$/u.test(wanted) && /^\d{8,}$/u.test(held)) return lettersOf(wanted) === held;
	return lettersOf(wanted) === lettersOf(held) && isWithinInOrder(wanted, held);
}

function plain(value: string): string {
	// Up, then down: `ß` and `SS` are one letter in two cases.
	return value.normalize("NFKC").toUpperCase().toLowerCase().replace(/\s+/gu, "").replace(/\u2212/gu, "-");
}
function lettersOf(value: string): string {
	return value.replace(/[^\p{L}\p{M}\p{N}]/gu, "");
}
/** What the number is of: a currency, or a share. */
function signsOf(value: string): string[] {
	return value.match(/[a-z]{0,3}\p{Sc}|%/gu) ?? [];
}
function isWithinInOrder(part: string, whole: string): boolean {
	let at = 0;
	for (const character of part) {
		at = whole.indexOf(character, at) + 1;
		if (!at) return false;
	}
	return true;
}

/** Compared as text: a long number has more digits than a `number` can hold. */
function canonical(whole: string, decimals = ""): string {
	const digits = whole.replace(/[^\d]/gu, "").replace(/^0+(?=\d)/u, "");
	const rest = decimals.replace(/0+$/u, "");
	const zero = digits === "0" && !rest;
	return `${whole.startsWith("-") && !zero ? "-" : ""}${digits}${rest ? `.${rest}` : ""}`;
}

/** The numbers `text` can stand for, with a point or a comma as the decimal mark. None when it is not written as one. */
function numbersIn(text: string): string[] {
	const [, before, body] = /^([^\d.,]*)(\d(?:[\d.,']*\d)?)[^\d]*$/u.exec(text) ?? [];
	if (before === undefined || body === undefined) return [];
	const sign = before.includes("-") ? "-" : "";
	return ([[".", ","], [",", "."]] as const).flatMap(([mark, group]) => {
		const [whole = "", decimals, ...more] = body.split(mark);
		if (more.length || (decimals !== undefined && !/^\d+$/u.test(decimals))) return [];
		const grouped = whole.includes("'") ? whole.split("'") : whole.split(group);
		const isNumber = grouped.every((part, i) => i === 0 ? /^\d+$/u.test(part) && (grouped.length === 1 || part.length <= 3) : /^\d{3}$/u.test(part));
		return isNumber ? [canonical(`${sign}${grouped.join("")}`, decimals)] : [];
	});
}
