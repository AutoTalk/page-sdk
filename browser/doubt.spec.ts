/**
 * A payment's dialog must never miss its question, whatever happens around it; one of the tasks, where nothing asks, should not ask for no reason.
 * Many mixed orders of presses, keys, uses by the agent, slow answers and parts that leave the page, the same ones at each run.
 */
import {elementOf, expect, idOf, test, type Ask, type Shop} from "./harness.js";

/** Enough to find each fault this rule has had. Raise it to search longer after a change of `openers.ts`. */
const SEQUENCES = 100;
const FILES = 4;

const page = `<header><button type="button">Theme</button></header><main>
	<section id="tasks"><h2>Tasks</h2><button type="button">Refresh</button><button type="button" id="task">Open task</button><div id="in-tasks"></div></section>
	<section id="payments"><h2>Payments</h2><button type="button" id="open">Open payment</button><button type="button" id="own">Pay later</button>
		<label>What <select id="what"><option value="">None</option><option value="r">Refund</option></select></label><label>Payee <input id="payee"></label>
		<table id="table"><tr><td>#1</td></tr></table></section>
	<div id="in-main"></div></main><div id="beside"></div>`;

/** The same numbers for the same seed (mulberry32). */
function numbers(seed: number): () => number {
	return () => {
		seed = (seed + 0x6D2B79F5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

async function sequence(open: (html: string, options: string, script: string) => Promise<Shop>, seed: number): Promise<string | null> {
	const next = numbers(seed * 7919 + 13);
	const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]!;
	const app = pick(["never", "important"]);
	const place = pick(["in-tasks", "in-main", "beside"]);
	const delay = pick([0, 400, 1500, 3000]);
	const waits = next() < 0.3;
	const leaves = next() < 0.35;
	const opener = pick(["task", "person", "agent", "handler", "choice", "text", "row"]);
	const steps = [`app ${app}, dialog ${place}, ${delay} ms${waits ? ", after a waiting one" : ""}${leaves ? ", in place of the payments" : ""}`];

	const shop = await open(page, `{ask: "${app}"}`, `
		agent.registerAsk(document.querySelector("main"), "never");
		const payments = document.querySelector("#payments"), gone = agent.registerAsk(payments, "important"), at = document.getElementById("${place}");
		const put = (name, label) => { at.innerHTML = "<div role='dialog' aria-label='" + name + "'><button type='button'>" + label + "</button></div>"; };
		const pay = () => { ${waits ? `put("Loading", "Wait");` : ""} setTimeout(() => { ${leaves ? "gone(); payments.remove();" : ""} put("Payment", "Pay it"); }, ${delay}); };
		document.querySelector("#open").onclick = document.querySelector("#what").onchange = document.querySelector("#payee").oninput = pay;
		document.querySelector("#task").onclick = () => put("Task", "Delete it");
		window.shut = () => { at.innerHTML = ""; };
		agent.registerElement("own", document.querySelector("#own"), {label: "Pay later", ops: ["click"], risk: "none", handlers: {click: pay}});
		agent.registerRegion("rows", {label: "Rows", rows: () => [{key: "a", cells: ["#1"]}], rowActions: {open: pay}}, document.querySelector("#table"));`);
	const {clock, keyboard} = shop.page;
	const click = (name: string) => shop.page.getByText(name, {exact: true}).first().click();
	/** The agent's own use; the page's clock goes on until it is answered. */
	const agentDoes = async (label: string | null, request: (target: string) => Ask) => {
		const reading = await shop.look();
		let answered = false;
		const answer = shop.ask({...request(label ? idOf(reading, label) : ""), snapshotId: reading.snapshotId}).finally(() => { answered = true; });
		for (let spent = 0; !answered && spent < 20_000; spent += 50) await clock.runFor(50);
		expect(await answer, `${seed}: ${label ?? "row"}`).toMatchObject({ok: true});
	};
	const act = (label: string, args: object = {op: "click"}) => agentDoes(label, (target) => ({op: "act", target, args: {...args, confirmed: true}}));
	const others: Record<string, () => Promise<unknown>> = {
		"refresh": () => click("Refresh"), "refresh by the agent": () => act("Refresh"), "copy": () => keyboard.press("Control+c"), "look": () => shop.look(),
		"theme": () => click("Theme"), "key": () => keyboard.press("j"),
		"a task's dialog": async () => { await click("Open task"); await clock.runFor(300); await shop.page.evaluate(() => (window as unknown as {shut: () => void}).shut()); },
	};
	const between = async (names: readonly string[]) => {
		for (let left = Math.floor(next() * 3); left > 0; left -= 1) {
			const name = pick(names);
			steps.push(name);
			await others[name]!();
			const ms = pick([0, 200, 600, 1300, 4000]);
			steps.push(`${ms} ms`);
			await clock.runFor(ms);
		}
	};
	// What only the tasks have to do with leaves their dialog what it is.
	const quiet = ["refresh", "refresh by the agent", "copy", "look"];
	const isTask = opener === "task";
	await between(isTask ? quiet : Object.keys(others));
	steps.push(`OPENED: ${opener}`);
	await ({
		task: () => click("Open task"), person: () => click("Open payment"), agent: () => act("Open payment"), handler: () => agentDoes(null, () => ({op: "act", target: "own", args: {op: "click", confirmed: true}})),
		choice: () => act("What", {op: "select", value: "r"}), text: () => agentDoes("Payee", (target) => ({op: "fill", args: {fields: [{target, value: "Ana"}], confirmed: true}})),
		row: () => agentDoes(null, () => ({op: "act", target: {region: "rows", rowKey: "a"}, args: {op: "open", confirmed: true}})),
	} as Record<string, () => Promise<unknown>>)[opener]!();
	await clock.runFor(isTask ? 600 : delay + 600);
	await between(isTask ? quiet : Object.keys(others).filter((name) => name !== "a task's dialog"));

	const said = elementOf(await shop.look(), isTask ? "Delete it" : "Pay it").ask ?? app;
	return (said === "never") === isTask ? null : `#${seed} says ${said}: ${steps.join(" · ")}`;
}

for (let file = 0; file < FILES; file += 1) {
	test(`whatever comes in between, a payment's dialog asks and a task's doesn't (${file + 1} of ${FILES})`, async ({open, page: tab}) => {
		await tab.clock.install();
		const wrong: string[] = [];
		for (let n = 0; n < SEQUENCES / FILES; n += 1) {
			const found = await sequence(open, file * SEQUENCES / FILES + n);
			if (found) wrong.push(found);
		}
		expect(wrong).toEqual([]);
	});
}
