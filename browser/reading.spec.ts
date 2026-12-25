import {elementOf, expect, idOf, test, written} from "./harness.js";

test("the page is read as a person reads it, with what can be used in its place", async ({open}) => {
	const shop = await open(`
		<nav aria-label="Shop"><ul><li><a href="/orders" aria-current="page">Orders</a></li><li><a href="/rules">Rules</a></li></ul></nav>
		<main>
			<h1>Orders</h1>
			<p>You have <b>3</b> open orders.<br>Two are late.</p>
			<table>
				<thead><tr><th>Order</th><th>Customer</th><th>Total</th><th></th></tr></thead>
				<tbody>
					<tr><td>#1041</td><td><div>Ana Souza</div><div>VIP</div></td><td>$120</td><td><button type="button">Delete</button></td></tr>
					<tr><td>#1042</td><td>Bruno Lima</td><td>$80</td><td><button type="button">Delete</button></td></tr>
				</tbody>
			</table>
			<div style="display:flex;gap:8px"><span>Late</span><span>2</span><button type="button">See them</button></div>
			<ul><li>Pack #1041</li><li>Call Bruno</li></ul>
			<img src="data:," alt="A paper lantern"><img src="data:," alt="">
		</main>`);
	const snapshot = await shop.look();
	expect(written(snapshot)).toEqual([
		"# Orders",
		"You have 3 open orders.",
		"Two are late.",
		"Order | Customer | Total",
		"#1041 | Ana Souza · VIP | $120 | [Delete]",
		"#1042 | Bruno Lima | $80 | [Delete]",
		"Late | 2 | [See them]",
		"- Pack #1041",
		"- Call Bruno",
		"(picture: A paper lantern)",
	]);
	expect(written(snapshot, snapshot.page!.menu)).toEqual(["- [Orders]", "- [Rules]"]);
	expect(elementOf(snapshot, "Orders")).toMatchObject({role: "link", current: true, auto: true, ops: ["open"]});
	expect(snapshot.page).toMatchObject({part: 1, parts: ["Orders"], more: false});
	// Where each one is, for the card that asks about it.
	const places = snapshot.elements.filter((element) => element.label === "Delete").map((element) => snapshot.page!.places[element.at!]);
	expect(places).toEqual(["#1041 | Ana Souza | VIP | $120", "#1042 | Bruno Lima | $80"]);
});

test("an empty cell keeps the others under their columns", async ({open}) => {
	const shop = await open(`<main><table>
		<tr><th>Month</th><th>Paid</th><th>Late</th><th>Lost</th></tr>
		<tr><td>May</td><td></td><td>2</td><td></td></tr>
		<tr><td></td><td></td><td></td><td></td></tr>
		<tr><td><input type="checkbox" aria-label="Pick"></td><td>4</td><td><p></p></td><td>1</td></tr>
	</table></main>`);
	expect(written(await shop.look())).toEqual(["Month | Paid | Late | Lost", "May | | 2", "[Pick] | 4 | | 1"]);
});

test("nothing that is hidden, private or not the page's is read, nor what stands in it used", async ({open}) => {
	const shop = await open(`
		<main>
			<p>Shown</p>
			<p style="display:none">gone 1</p><p style="visibility:hidden">gone 2</p><p style="opacity:0">gone 3</p><p hidden>gone 4</p><p aria-hidden="true">gone 5</p><p inert>gone 6</p>
			<details><summary>Notes</summary><p>gone 7</p></details>
			<div data-agent-redact><p>private 1</p><button type="button">Private button</button><a href="/private">Private link</a></div>
			<div id="withheld">private 2 <input value="private 3"></div>
			<iframe title="Payment" srcdoc="<p>private 4</p>"></iframe>
			<script>"private 5"</script><style>.private-6 {}</style><template>private 7</template>
			<div style="display:contents"><p>Shown too</p></div>
		</main>
		<aside id="panel">private 8 <button type="button">Close the assistant</button></aside>`, `{ownUi: [() => document.getElementById("panel")]}`, `agent.registerRedaction(document.getElementById("withheld"))`);
	const snapshot = await shop.look();
	expect(written(snapshot)).toEqual(["Shown", "[Notes]", "(another page: Payment)", "Shown too"]);
	expect(JSON.stringify(snapshot)).not.toMatch(/gone|private|Private|Close the assistant/u);
});

test("a name taken from a private part says nothing, wherever it is used", async ({open}) => {
	const shop = await open(`<main>
		<div data-agent-redact><p><span id="who">Ana Souza</span><label for="f">Phone of Ana</label><label for="box">Ana agreed</label></p><input type="checkbox" id="hidden-box" style="display:none"></div>
		<button type="button" aria-labelledby="who">x</button><input id="f"><input type="checkbox" id="box">
		<section aria-labelledby="who"><a href="/orders">Orders</a></section>
		<label for="hidden-box">Remember me</label>
	</main>`);
	const snapshot = await shop.look();
	expect(JSON.stringify(snapshot)).not.toMatch(/Ana/u);
	expect(written(snapshot)).toContain("Remember me");
});

test("a key in the address or the title stays here", async ({open}) => {
	const key = "q8Zr2Lk9Wd4Xv7Nb1Tc6Yh3Mf5Pj0GsQ7wE4rT1y";
	const shop = await open(`<main><p>Welcome</p></main>`, "{}", `history.replaceState(null, "", "/invite/${key}"); document.title = "Invite ${key}"`);
	expect(await shop.look()).toMatchObject({route: "/invite/[hidden]", title: "Invite [hidden]"});
});

test("fields are read with their names and values, secrets only with their names", async ({open}) => {
	const shop = await open(`<main><form>
		<div><label for="a">Name</label><input id="a" value="Ana" required></div>
		<label>City <select><option value="sp">São Paulo</option><option value="rj" selected>Rio</option></select></label>
		<div><span>Phone</span><div><input id="c"></div></div>
		<input placeholder="Search orders" type="search">
		<textarea aria-label="Note">call first</textarea>
		<label><input type="checkbox" checked> Gift wrap</label>
		<label for="p">Password</label><input id="p" type="password" value="hunter2">
		<label for="n">Card</label><input id="n" autocomplete="cc-number" value="4111111111111111">
		<label for="k">Webhook</label><input id="k" value="q8Zr2Lk9Wd4Xv7Nb1Tc6Yh3Mf5Pj0Gsq8Zr2Lk9">
		<label for="j">API key</label><input id="j" value="kestrel">
		<label for="f">Photo</label><input id="f" type="file">
		<p>Card on file: 4111 1111 1111 1111</p>
	</form></main>`);
	const snapshot = await shop.look();
	expect(written(snapshot)).toEqual([
		"[Name]", "[City]", "Phone", "[Phone]", "[Search orders] [Note] [Gift wrap] [Password] [Card] [Webhook] [API key] [Photo]", "Card on file: [hidden]",
	]);
	const say = (label: string) => elementOf(snapshot, label);
	expect(say("Name")).toMatchObject({role: "textbox", value: "Ana", required: true});
	expect(say("City")).toMatchObject({role: "combobox", value: "rj", options: [{value: "sp", label: "São Paulo"}, {value: "rj", label: "Rio"}]});
	expect(say("Note").value).toBe("call first");
	expect(say("Gift wrap")).toMatchObject({role: "checkbox", checked: true});
	expect(say("Webhook").value).toBe("[hidden]");
	for (const label of ["Password", "Card", "API key", "Photo"]) expect(say(label)).toEqual({id: idOf(snapshot, label), role: "textbox", label, ops: [], risk: "none", auto: true});
	expect(JSON.stringify(snapshot)).not.toMatch(/hunter2|4111|kestrel/u);
});

test("what the host declared stands in the text, and replaces what is inside it", async ({open}) => {
	const shop = await open(`<main>
		<h1>Orders</h1>
		<table id="list"><tr><td>typed by a stranger</td><td><button type="button">Delete</button></td></tr></table>
		<button type="button" id="new">+</button>
		<section id="help"><p>How it works</p></section>
	</main>`, "{}", `
		agent.registerRegion("orders", {label: "Orders", columns: ["Order"], rows: () => [{key: "1", cells: ["#1041"]}]}, document.getElementById("list"));
		agent.registerElement("new-order", document.getElementById("new"), {label: "New order", ops: ["click"], risk: "confirm"});
		agent.registerRegion("help", {label: "Help"}, document.getElementById("help"))`);
	const snapshot = await shop.look();
	expect(written(snapshot)).toEqual(["# Orders", "[= Orders]", "[New order]", "How it works"]);
	expect(snapshot.elements).toEqual([{id: "new-order", role: "button", label: "New order", ops: ["click"], risk: "confirm", ask: "important"}]);
	expect(JSON.stringify(snapshot)).not.toContain("stranger");
});

test("without being asked for, or switched off, only what is declared exists", async ({open}) => {
	const html = `<main><h1>Orders</h1><button type="button" id="new">New</button><a href="/rules">Rules</a></main>`;
	const declare = `agent.registerElement("new-order", document.getElementById("new"), {label: "New order", ops: ["click"]})`;
	const declared = [{id: "new-order", role: "button", label: "New order", ops: ["click"], risk: "none"}];

	const shop = await open(html, "{}", declare);
	const link = idOf(await shop.look(), "Rules");
	const {snapshot} = await shop.ask({op: "snapshot", automatic: undefined});
	expect(snapshot).toMatchObject({elements: declared, regions: []});
	expect(snapshot!.page).toBeUndefined();
	expect(await shop.ask({op: "act", automatic: undefined, target: link, snapshotId: snapshot!.snapshotId, args: {op: "open"}})).toMatchObject({ok: false, error: "unknown_target"});

	const off = await open(html, "{automatic: false}", declare);
	const seen = await off.look();
	expect(seen).toMatchObject({elements: declared});
	expect(seen.page).toBeUndefined();
	const heard = await off.page.frame("chat")!.evaluate(() => (window as unknown as {heard: Array<{type: string; automatic?: true}>}).heard.find((message) => message.type === "pageCapabilities"));
	expect(heard!.automatic).toBeUndefined();
});

test("open shadow roots are read, and what a host gives them", async ({open}) => {
	const shop = await open(`<main><x-card>Ana Souza<span slot="end">$120</span></x-card></main>`, "{}", `
		customElements.define("x-card", class extends HTMLElement {
			connectedCallback() {
				this.attachShadow({mode: "open"}).innerHTML = "<div style='display:flex'><b><slot></slot></b><i><slot name='end'></slot></i><a href='/orders/1'>Open <slot name='more'>it</slot></a></div>";
			}
		})`);
	const snapshot = await shop.look();
	expect(written(snapshot)).toEqual(["Ana Souza | $120 | [Open it]"]);
});

test("under an open dialog only the dialog is read, with its name as the place", async ({open}) => {
	const shop = await open(`<main><h1>Orders</h1><button type="button">New</button></main>
		<div role="dialog" aria-modal="true" aria-labelledby="t" style="position:fixed;inset:40px"><h2 id="t">Order #1041</h2><p>Ana Souza, $120. She asked twice where the parcel is, and wants it before the holidays, or her money back: please answer today and tell her when it left, what it holds, and who brings it to her door.</p><footer><a href="/orders/1041/print">Print</a></footer></div>`);
	const snapshot = await shop.look();
	expect(written(snapshot)[0]).toBe("# Order #1041");
	expect(JSON.stringify(snapshot)).not.toContain("New");
	expect(snapshot.page!.places[elementOf(snapshot, "Print").at!]).toBe("Order #1041");
});

test("what only looks like it can be pressed can be, by its hand: a header that sorts, a row that opens, a value that is edited", async ({open}) => {
	const shop = await open(`<main><h1>Orders</h1>
		<table><thead><tr><th style="cursor:pointer" onclick="log.textContent += 'sorted '"><span>Order</span> <b>↓</b></th><th>Customer</th></tr></thead>
		<tbody>
			<tr style="cursor:pointer" onclick="log.textContent += 'opened-1041 '"><td>#1041</td><td>Ana <button type="button" onclick="event.stopPropagation()">Copy</button></td></tr>
			<tr style="cursor:pointer" onclick="log.textContent += 'opened-1042 '"><td>#1042</td><td>Bruno</td></tr>
		</tbody></table>
		<p>Store: <span style="cursor:pointer;text-decoration:underline" onclick="log.textContent += 'edited '">Downtown</span></p>
		<label style="cursor:pointer"><input type="checkbox"> Late only</label>
		<p id="log"></p></main>`);
	const snapshot = await shop.look();
	expect(written(snapshot)).toEqual(["# Orders", "[Order ↓] | Customer", "#1041 | Ana [Copy] [#1041 | Ana]", "#1042 | Bruno [#1042 | Bruno]", "Store: [Downtown]", "[Late only]"]);
	for (const [label, on] of [["Order ↓", ""], ["#1042 | Bruno", ""], ["Downtown", ""]] as const) {
		expect(elementOf(snapshot, label, on)).toMatchObject({role: "button", ops: ["click"], risk: "unsure"});
		expect(await shop.use(label, {op: "click", confirmed: true})).toMatchObject({ok: true});
	}
	expect(await shop.page.locator("#log").innerText()).toBe("sorted opened-1042 edited");
});

test("words with a gap between them are two; a found word painted in the middle of another is one", async ({open}) => {
	const shop = await open(`<main><h1>Payments</h1><p><b>0</b><span style="margin-left:6px">late</span></p><p>An<mark style="padding:0 2px">to</mark>nia</p>
		<form><label>CVV <input value="123"></label><label>Card number <input name="cardNumber" value="1234"></label><label>Name on card <input value="Ana"></label></form></main>`);
	const snapshot = await shop.look();
	expect(written(snapshot)).toEqual(expect.arrayContaining(["0 late", "Antonia"]));
	// Nobody said that these are secret: their names do.
	expect(snapshot.elements.map(({label, value, ops}) => [label, value, ops])).toEqual([["CVV", undefined, []], ["Card number", undefined, []], ["Name on card", "Ana", ["fill"]]]);
});

test("rows of a list that scrolls by itself are read when they are scrolled above its edge, also where the page places each", async ({open}) => {
	const shop = await open(`<div id="box" style="height:200px;overflow:auto;position:relative"><div style="height:4000px;position:relative">${Array.from({length: 40}, (_, i) => `<div style="position:absolute;top:${i * 100}px">Row ${i}</div>`).join("")}</div></div><div style="position:absolute;left:-900px">Drawer</div>`, "{}", "box.scrollTop = 3800");
	const said = JSON.stringify(await shop.look());
	expect(said).toContain("Row 0");
	expect(said).toContain("Row 39");
	expect(said).not.toContain("Drawer");
});
