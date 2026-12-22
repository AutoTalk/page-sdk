import {vi} from "vitest";
import {createPageAgent, type PageAgent, type PageAgentOptions} from "../src/index.js";
import type {PageHostError, PageSnapshot} from "../src/protocol.js";

export const CHAT = "https://chat.example.com";

export interface Result {
	type: string;
	requestId: string;
	ok: boolean;
	error?: PageHostError;
	reason?: string;
	snapshot?: PageSnapshot;
	value?: string;
	events?: string[];
	route?: string;
	image?: Blob;
}

/** A page with a chat iframe, and what the chat got. Fake timers: `flush` lets a request run to its answer. */
export function openPage(html: string, options: Partial<PageAgentOptions> = {}) {
	document.body.innerHTML = `${html}<iframe id="chat"></iframe>`;
	const iframe = document.getElementById("chat") as HTMLIFrameElement;
	const chat = iframe.contentWindow!;
	const sent: Array<{message: Record<string, unknown>; origin: unknown}> = [];
	vi.spyOn(chat, "postMessage").mockImplementation(((message: Record<string, unknown>, origin: unknown) => {
		sent.push({message, origin});
	}) as typeof chat.postMessage);
	const agent = createPageAgent({iframe, chatOrigin: CHAT, dev: false, ...options});
	agents.push(agent);

	let count = 0;
	const say = (data: unknown, from: {source?: Window | null; origin?: string} = {}) => {
		window.dispatchEvent(new MessageEvent("message", {data, source: chat, origin: CHAT, ...from}));
	};
	const messages = (type: string) => sent.filter((entry) => entry.message.type === type).map((entry) => entry.message);
	const results = () => messages("pageResult") as unknown as Result[];
	const send = (request: Record<string, unknown>): string => {
		count += 1;
		const requestId = (request.requestId as string | undefined) ?? `r_${count}`;
		say({type: "pageRequest", v: 1, deadlineAt: Date.now() + 15_000, ...request, requestId});
		return requestId;
	};
	const ask = async (request: Record<string, unknown>, ms = 3000): Promise<Result> => {
		const id = send(request);
		await flush(ms);
		const result = results().filter((entry) => entry.requestId === id).at(-1);
		if (!result) throw new Error(`no answer to ${id}`);
		return result;
	};
	const look = async (args: object = {}): Promise<PageSnapshot> => (await ask({op: "snapshot", args})).snapshot!;
	/** Takes a snapshot, then acts on what it showed, as the agent does. */
	const act = async (target: unknown, args: object, more: object = {}) => ask({op: "act", target, args, snapshotId: (await look()).snapshotId, ...more});
	const fill = async (fields: Record<string, string>, args: object = {}, more: object = {}) => ask({
		op: "fill", snapshotId: (await look()).snapshotId, args: {fields: Object.entries(fields).map(([target, value]) => ({target, value})), ...args}, ...more,
	});
	return {agent, iframe, chat, sent, say, send, ask, look, act, fill, results, messages, $: <E extends Element = HTMLElement>(selector: string) => document.querySelector<E>(selector)!};
}

const agents: PageAgent[] = [];
export function closePages(): void {
	for (const agent of agents.splice(0)) agent.destroy();
	document.body.innerHTML = "";
	document.head.innerHTML = "";
	sessionStorage.clear();
	history.replaceState(null, "", "/");
}

export async function flush(ms = 3000): Promise<void> {
	await vi.advanceTimersByTimeAsync(ms);
}

/**
 * A person's press. No script can make a trusted event, jsdom's included, so the capture listeners the SDK put on the
 * window are called with one.
 */
export function personDoes(type: "pointerdown" | "keydown", path: EventTarget[] = [document.body, window]): number {
	const listeners = windowListeners.filter((entry) => entry.type === type);
	for (const {listener} of listeners) listener({type, isTrusted: true, composedPath: () => path} as unknown as Event);
	return listeners.length;
}
let windowListeners: Array<{type: string; listener: (event: Event) => void}> = [];
export function watchWindowListeners(): void {
	const add = window.addEventListener;
	const remove = window.removeEventListener;
	windowListeners = [];
	vi.spyOn(window, "addEventListener").mockImplementation(((type: string, listener: (event: Event) => void, options?: AddEventListenerOptions) => {
		windowListeners.push({type, listener});
		add.call(window, type, listener, options);
	}) as typeof window.addEventListener);
	vi.spyOn(window, "removeEventListener").mockImplementation(((type: string, listener: (event: Event) => void, options?: AddEventListenerOptions) => {
		windowListeners = windowListeners.filter((entry) => entry.type !== type || entry.listener !== listener);
		remove.call(window, type, listener, options);
	}) as typeof window.removeEventListener);
}
