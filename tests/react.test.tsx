import {act, cleanup, render} from "@testing-library/react";
import {StrictMode, useRef, useState} from "react";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {
	PageAgentProvider, useAgentAsk, useAgentElement, useAgentFunction, useAgentLook, useAgentMessage, useAgentRedaction, useAgentRegion, useAgentRoute, usePageAgent,
} from "../src/react.js";
import type {PageAsks} from "../src/index.js";
import {CHAT} from "./harness.js";

declare global {
	var IS_REACT_ACT_ENVIRONMENT: boolean;
}

const saved = vi.fn();
function Form({label = "Code"}: {label?: string}) {
	const [code, setCode] = useState("");
	const field = useAgentElement<HTMLInputElement>("code", {label, ops: ["fill"], share: "value"});
	const save = useAgentElement<HTMLButtonElement>("save", {label: "Save", ops: ["click"], risk: "confirm"});
	const list = useAgentRegion("list", {label: "List", rows: () => [{key: "k", cells: [code]}]});
	const error = useAgentMessage();
	const hidden = useAgentRedaction();
	const chart = useAgentLook("chart", {label: "Chart", capture: () => new Blob(["x"], {type: "image/png"})});
	useAgentRoute("home", {label: `Home ${label}`, navigate: () => {}});
	useAgentFunction("reset", {label: "Reset", description: "Empties the form", risk: "none", run: () => setCode("")});
	return (
		<>
			<input ref={field} value={code} onChange={(event) => setCode(event.target.value.toUpperCase())}/>
			<button ref={save} disabled={!code} onClick={() => saved(code)}>Save</button>
			<ul ref={list as React.RefObject<HTMLUListElement | null>}/>
			<p ref={error as React.RefObject<HTMLParagraphElement | null>}>Bad <b ref={hidden}>secret</b></p>
			<i ref={chart}/>
		</>
	);
}

/** Takes digits only: React puts anything else back. */
function Quantity() {
	const [value, setValue] = useState("7");
	const field = useAgentElement<HTMLInputElement>("quantity", {label: "Quantity", ops: ["fill"]});
	return <input ref={field} value={value} onChange={(event) => {
		if (/^\d*$/.test(event.target.value)) setValue(event.target.value);
	}}/>;
}

function App({show = true, label, chatOrigin = CHAT as string | null}: {show?: boolean; label?: string; chatOrigin?: string | null}) {
	const iframe = useRef<HTMLIFrameElement>(null);
	return (
		<PageAgentProvider iframeRef={iframe} chatOrigin={chatOrigin} dev={false}>
			{show && <Form {...(label ? {label} : {})}/>}
			<iframe ref={iframe} title="Chat"/>
		</PageAgentProvider>
	);
}

describe("react", () => {
	beforeEach(() => {
		globalThis.IS_REACT_ACT_ENVIRONMENT = true;
		saved.mockClear();
	});
	afterEach(cleanup);

	const mount = (ui: React.ReactElement) => {
		const view = render(ui);
		const chat = view.container.querySelector("iframe")!.contentWindow!;
		const sent: Array<Record<string, any>> = []; // eslint-disable-line @typescript-eslint/no-explicit-any
		vi.spyOn(chat, "postMessage").mockImplementation(((message: Record<string, unknown>) => void sent.push(message)) as typeof chat.postMessage);
		const wait = (ms = 3000) => act(() => vi.advanceTimersByTimeAsync(ms));
		const say = (data: object) => act(() => void window.dispatchEvent(new MessageEvent("message", {data, source: chat, origin: CHAT})));
		let count = 0;
		const ask = async (request: object) => {
			count += 1;
			say({type: "pageRequest", v: 1, requestId: `q_${count}`, deadlineAt: Date.now() + 15_000, ...request});
			await wait();
			const answers = sent.filter((message) => message.requestId === `q_${count}`);
			expect(answers).toHaveLength(1);
			return answers[0]!;
		};
		return {view, sent, say, wait, ask};
	};

	it("drives a controlled input and a button under StrictMode, each once", async () => {
		const page = mount(<StrictMode><App/></StrictMode>);
		const first = await page.ask({op: "snapshot"});
		expect(first.snapshot).toMatchObject({
			elements: [{id: "code", value: "", ops: ["fill"]}, {id: "save", disabled: true, risk: "confirm"}],
			regions: [{id: "list"}], messages: [{text: "Bad"}],
		});
		const filled = await page.ask({op: "fill", snapshotId: first.snapshot.snapshotId, args: {fields: [{target: "code", value: "winter5"}]}});
		// Upper case: React's own onChange ran, and its state is what the field shows.
		expect(filled.snapshot.elements[0].value).toBe("WINTER5");
		expect(filled.snapshot.regions[0].rows[0].cells).toEqual(["WINTER5"]);
		expect(page.view.container.querySelector("input")!.value).toBe("WINTER5");
		expect(await page.ask({op: "act", target: "save", snapshotId: filled.snapshot.snapshotId, args: {op: "click", confirmed: true}})).toMatchObject({ok: true});
		expect(saved.mock.calls).toEqual([["WINTER5"]]);
		expect((await page.ask({op: "call", target: "reset"})).ok).toBe(true);
		// `act` holds React's own scheduling back until the answer is out: read the page again.
		expect((await page.ask({op: "snapshot"})).snapshot.elements[0].value).toBe("");
	});

	it("useAgentAsk and the provider's ask, under StrictMode: the newest word counts, and an area goes with its component", async () => {
		const iframe = {current: null as HTMLIFrameElement | null};
		function Tasks({ask}: {ask: PageAsks}) {
			const area = useAgentAsk<HTMLDivElement>(ask);
			return <div ref={area}><button type="button">Delete</button></div>;
		}
		const app = (ask: PageAsks | undefined, tasks: PageAsks | null) => (
			<StrictMode><PageAgentProvider iframeRef={iframe} chatOrigin={CHAT} dev={false} {...(ask ? {ask} : {})}>
				{tasks ? <Tasks ask={tasks}/> : <button type="button">Delete</button>}<iframe ref={iframe} title="Chat"/>
			</PageAgentProvider></StrictMode>
		);
		const page = mount(app(undefined, "never"));
		page.say({type: "widgetReady", v: 1});
		await page.wait();
		const told = () => page.sent.filter(({type}) => type === "pageCapabilities").at(-1)!.ask;
		const said = async () => (await page.ask({op: "snapshot", automatic: true})).snapshot.elements.map(({ask}: {ask?: string}) => ask);
		expect([told(), await said()]).toEqual([undefined, ["never"]]);
		page.view.rerender(app("never", "always"));
		await page.wait();
		expect([told(), await said()]).toEqual(["never", ["always"]]);
		page.view.rerender(app("always", null));
		await page.wait();
		expect([told(), await said()]).toEqual(["always", [undefined]]);
	});

	it("says so when a controlled input put its own value back", async () => {
		const iframe = {current: null as HTMLIFrameElement | null};
		const page = mount(<PageAgentProvider iframeRef={iframe} chatOrigin={CHAT} dev={false}><Quantity/><iframe ref={iframe} title="Chat"/></PageAgentProvider>);
		const fill = async (value: string) => {
			const {snapshot} = await page.ask({op: "snapshot"});
			return page.ask({op: "fill", snapshotId: snapshot.snapshotId, args: {fields: [{target: "quantity", value}]}});
		};
		expect(await fill("twelve")).toMatchObject({ok: false, error: "value_rejected"});
		expect(page.view.container.querySelector("input")!.value).toBe("7");
		expect(await fill("12")).toMatchObject({ok: true});
	});

	it("follows new labels, and forgets what unmounted", async () => {
		const page = mount(<StrictMode><App/></StrictMode>);
		page.say({type: "widgetReady"});
		await page.wait();
		const told = () => page.sent.filter((message) => message.type === "pageCapabilities");
		expect(told()).toHaveLength(1);
		page.view.rerender(<StrictMode><App label="Código"/></StrictMode>);
		await page.wait();
		expect(told()[1]).toMatchObject({routes: [{label: "Home Código"}]});
		expect((await page.ask({op: "snapshot"})).snapshot.elements[0].label).toBe("Código");
		page.view.rerender(<StrictMode><App show={false}/></StrictMode>);
		await page.wait();
		expect(told()[2]).toMatchObject({routes: [], functions: [], looks: []});
		expect((await page.ask({op: "snapshot"})).snapshot).toMatchObject({elements: [], regions: [], messages: []});
	});

	it("hears nothing until the chat's origin is known", async () => {
		const page = mount(<App chatOrigin={null}/>);
		page.say({type: "pageRequest", v: 1, requestId: "a", op: "snapshot", deadlineAt: Date.now() + 9000});
		await page.wait();
		expect(page.sent).toEqual([]);
		page.view.rerender(<App/>);
		expect((await page.ask({op: "snapshot"})).ok).toBe(true);
	});

	it("does nothing without a provider", () => {
		const Alone = () => <span>{String(usePageAgent())}</span>;
		expect(render(<><Alone/><Form/></>).container.textContent).toContain("null");
	});
});
