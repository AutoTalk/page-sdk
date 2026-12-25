import {describe, expect, it} from "vitest";
import {Clocks, Feeds, Holdings, Sum, withoutAgo, withoutCounts} from "../src/holdings.js";
import {Leases} from "../src/leases.js";

describe("what a record says a moment later too", () => {
	it.each([
		["Ana, 5 minutes ago", "Ana,"], ["2h ago", ""], ["há 5 min", ""], ["Atualizado há 2 horas", "Atualizado"], ["hace 3 días", ""], ["3 dias atrás", ""], ["Expira em 2 dias", "Expira"], ["just now", ""], ["agora mesmo", ""], ["an hour ago", ""],
		["Size: 5 m", "Size: 5 m"], ["Room 12", "Room 12"], ["12 Nov", "12 Nov"], ["Agora Ltda", "Agora Ltda"], ["In 1042 pieces", "In 1042 pieces"],
	])("%s", (text, rest) => expect(withoutAgo(text).trim()).toBe(rest));
});

describe("a title without what it counts or adds up", () => {
	it.each([
		["Orders (3)", "Orders"], ["3 selected", "selected"], ["1–10 of 57", "of"], ["Page 2 of 5", "Page of"], ["Total: $1,200.50", "Total:"], ["R$ 25,00 a pagar", "R a pagar"], ["0 of 20", "of"], ["3", ""],
		["Order 7", "Order 7"], ["Mesa 12", "Mesa 12"], ["1042", "1042"], ["#1042", "#1042"], ["Order 1042", "Order 1042"], ["Ana Souza", "Ana Souza"], ["Fatura 11/2026", "Fatura 11/2026"], ["Page 1/5", "Page"],
	])("%s", (text, rest) => expect(withoutCounts(text)).toBe(rest));
});

describe("a clock", () => {
	const looks = (...said: Array<[text: string, at: number]>) => {
		const clocks = new Clocks();
		const p = document.createElement("p");
		return said.map(([text, at]) => {
			p.textContent = text;
			return clocks.runs(p.firstChild!, text, at);
		});
	};
	it("is known once it has kept time, though its text is put in anew", () => {
		expect(looks(["Ends in 1:05", 0], ["Ends in 1:02", 3], ["Ends in 0:59", 6])).toEqual([false, true, true]);
		expect(looks(["59 s left", 0], ["57 s left", 2])).toEqual([false, true]);
		// A bare number has to do so twice.
		expect(looks(["59", 0], ["57", 2], ["55", 4])).toEqual([false, false, true]);
	});
	it("is not a number that only changes, an hour of the day, or one that stood still", () => {
		expect(looks(["#1042", 0], ["#1043", 9], ["#1044", 12])).toEqual([false, false, false]);
		expect(looks(["12:30", 0], ["14:00", 5], ["12:30", 9])).toEqual([false, false, false]);
		expect(looks(["Ends in 1:05", 0], ["Ends in 1:02", 3], ["Ends in 1:02", 30])).toEqual([false, true, false]);
		expect(looks(["Ends in 1:05", 0], ["Starts in 1:02", 3])).toEqual([false, false]);
	});
});

describe("what an element holds", () => {
	const of = (html: string, foreign = "") => {
		document.body.innerHTML = html;
		return new Holdings((el) => foreign !== "" && el.matches(foreign), new Clocks(), new Feeds()).of(document.body.firstElementChild!);
	};
	const same = (a: string, b: string, which: "all" | "steady" = "all") => of(a)[which].toString() === of(b)[which].toString();

	it("is the same whatever stands around it, and hidden or not", () => {
		expect(same(`<li>Ana <b>12 Nov</b></li>`, `<ul><li><span>Ana</span> <b>12 Nov</b></li></ul>`)).toBe(true);
		expect(same(`<li>Ana <b hidden>12 Nov</b></li>`, `<li>Ana <b>12 Nov</b></li>`)).toBe(true);
	});
	it("is another when its order, an address, a picture, a hidden field, a script or what a field holds is", () => {
		for (const [a, b] of [
			[`<p><i>Ana</i> to <i>Bia</i></p>`, `<p><i>Bia</i> to <i>Ana</i></p>`],
			[`<p><a href="/1">View</a></p>`, `<p><a href="/2">View</a></p>`], [`<p><img src="/1.png"></p>`, `<p><img src="/2.png"></p>`],
			[`<p style="background:url(/1.png)">x</p>`, `<p style="background:url(/2.png)">x</p>`], [`<p data-order-id="1">x</p>`, `<p data-order-id="2">x</p>`],
			[`<p><input type="hidden" name="order" value="1"></p>`, `<p><input type="hidden" name="order" value="2"></p>`], [`<p><button onclick="del(1)">Delete</button></p>`, `<p><button onclick="del(2)">Delete</button></p>`],
			[`<p><input value="Ana"></p>`, `<p><input value="Bia"></p>`], [`<li id="order-1">x</li>`, `<li id="order-2">x</li>`],
			[`<p data-file-id="mui-5">x</p>`, `<p data-file-id="mui-6">x</p>`], [`<p data-key="${"x".repeat(300)}5">x</p>`, `<p data-key="${"x".repeat(300)}6">x</p>`], [`<p><time datetime="2026-12-20">2 days ago</time></p>`, `<p><time datetime="2026-12-21">2 days ago</time></p>`],
		] as const) expect(same(a, b), a).toBe(false);
	});
	it("is not another for what a tick says, a token of the form, an id the page draws anew, a message, or the chat", () => {
		for (const [a, b] of [
			[`<p><input type="checkbox" checked> Ana</p>`, `<p><input type="checkbox"> Ana</p>`], [`<p><input type="hidden" name="csrf_token" value="1"></p>`, `<p><input type="hidden" name="csrf_token" value="2"></p>`],
			[`<li id="radix-1" data-trigger-id=":r1:">x</li>`, `<li id="radix-2" data-trigger-id=":r2:">x</li>`], [`<p>x<span role="status">Saved</span></p>`, `<p>x</p>`], [`<p class="open" data-state="open">x</p>`, `<p>x</p>`],
		] as const) expect(same(a, b), a).toBe(true);
		expect(of(`<p>Ana<span class="chat">3 new</span></p>`, ".chat").all.toString()).toBe(of(`<p>Ana</p>`).all.toString());
	});
	it("stays the same while its form is filled in, and never looks at a password", () => {
		expect(same(`<p>Lantern <input value="1"> $20.00</p>`, `<p>Lantern <input value="3"> $60.00</p>`, "steady")).toBe(true);
		expect(same(`<p>Lantern <input value="1"></p>`, `<p>Match <input value="1"></p>`, "steady")).toBe(false);
		for (const field of [`type="password"`, `name="cvv"`, `autocomplete="one-time-code"`]) expect(same(`<p><input ${field} value="1"></p>`, `<p><input ${field} value="2"></p>`), field).toBe(true);
	});
	it("says something when a word, a link or a value does: the names of buttons are the same on every record", () => {
		expect(of(`<li><button>Edit</button><button>Delete</button></li>`).says).toBe(0);
		expect(of(`<li>Ana <button>Delete</button></li>`).says).toBe(1);
		expect(of(`<li><a href="/1"><b>Ana</b> <i>Souza</i></a></li>`).says).toBe(1);
		expect(of(`<li><img alt="Ana" src="/1.png"></li>`).says).toBe(1);
		expect(of(`<li><input value="Ana"></li>`).says).toBe(1);
	});
	it("counts what is private, and never as the same words that everybody can read", () => {
		const rows = (cell: string) => { document.body.innerHTML = `<p><i>Exam</i> ${cell}</p>`; return new Holdings(() => false, new Clocks(), new Feeds(), (el) => el.matches("[data-agent-redact]")).of(document.body.firstElementChild!).all.toString(); };
		const [one, other, open] = [rows("<b data-agent-redact>positive</b>"), rows("<b data-agent-redact>negative</b>"), rows("<b>positive</b>")];
		expect(new Set([one, other, open]).size).toBe(3);
	});
	it("says apart what is to be paid, and what it only announces", () => {
		expect(same(`<p>Total R$ 10,00</p>`, `<p>Total R$ 90.000,00</p>`, "steady")).toBe(true);
		const amounts = (html: string) => of(html).amounts.toString();
		expect(amounts(`<p>Total R$ 10,00</p>`)).not.toBe(amounts(`<p>Total R$ 90.000,00</p>`));
		expect(amounts(`<p>3 items</p>`)).toBe(amounts(`<p>4 items</p>`));
		expect(of(`<p><i role="status">Ticket 5</i></p>`).live.toString()).not.toBe(of(`<p><i role="status">Ticket 6</i></p>`).live.toString());
	});
	it("two that are put together say what one of both would", () => {
		const [one, two, both] = [new Sum(), new Sum(), new Sum()];
		["a", "b"].forEach((text) => { one.say(text); both.say(text); });
		["c", "d"].forEach((text) => { two.say(text); both.say(text); });
		one.add(two);
		expect(one.toString()).toBe(both.toString());
	});
});

describe("ids for what nothing tells apart", () => {
	const els = (n: number) => Array.from({length: n}, () => document.createElement("button"));
	it("hold while the very same stand there, and never pass on", () => {
		const leases = new Leases();
		const [a, b, c] = els(3) as unknown as [Element, Element, Element];
		expect(leases.of("k", [a])).toEqual([""]);
		const two = leases.of("k", [a, b]);
		expect(new Set([...two, ""]).size).toBe(3);
		expect(leases.of("k", [a, b])).toEqual(two);
		const others = [leases.of("k", [b]), leases.of("k", [b, a]), leases.of("k", [a, b, c]), leases.of("k", [a, b])].flat();
		expect(new Set([...others, ...two, ""]).size).toBe(others.length + 3);
		// Alone again, and drawn anew: the same one, as far as anybody can tell.
		expect(leases.of("k", [c])).toEqual(leases.of("k", [a]));
		expect(new Leases().of("k", [a, b])).not.toEqual(new Leases().of("k", [a, b]));
	});
	it("of fields: the first keeps its own when others are added, and each while its element is there", () => {
		const leases = new Leases();
		const [a, b, c] = els(3) as unknown as [Element, Element, Element];
		expect(leases.ofFields("k", [a])).toEqual([""]);
		const [first, second] = leases.ofFields("k", [a, b]);
		expect(first).toBe("");
		expect(leases.ofFields("k", [a, b, c]).slice(0, 2)).toEqual(["", second]);
		expect(leases.ofFields("k", [b, c])[0]).toBe(second);
	});
});
