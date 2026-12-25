"use client";
import {createContext, useContext, useEffect, useRef, useState, type ReactNode, type RefObject} from "react";
import {createPageAgent, type PageAgent, type PageAgentOptions} from "./agent.js";
import type {PageAsks} from "./protocol.js";
import type {ElementOptions, FunctionOptions, LookOptions, MessageOptions, RegionOptions, RouteOptions, Unregister} from "./registry.js";

const PageAgentContext = createContext<PageAgent | null>(null);

export interface PageAgentProviderProps extends Omit<PageAgentOptions, "iframe" | "getChatWindow" | "chatOrigin" | "autoStart"> {
	/** The chat's iframe. It may mount later, or never. */
	iframeRef: RefObject<HTMLIFrameElement | null>;
	/** Null while it is not known: nothing is sent or heard. */
	chatOrigin: string | null;
	children?: ReactNode;
}

/** Keeps the newest value readable from callbacks that were made once. */
function useLatest<T>(value: T): RefObject<T> {
	const ref = useRef(value);
	useEffect(() => {
		ref.current = value;
	});
	return ref;
}

/**
 * Makes one agent for the components under it. Callbacks, labels, `ask` and `chatOrigin` may change at any time;
 * `attributeIds`, `ops`, `events`, `messages`, `controlBar`, `ownUi` and `dev` are read once.
 */
export function PageAgentProvider({children, ...props}: PageAgentProviderProps) {
	const latest = useLatest(props);
	// Made during the first render, so children can register before the provider's own effect starts it.
	const [agent] = useState(() => {
		const {iframeRef, chatOrigin: _origin, onPoint, onControl: _onControl, labels: _labels, ask: _ask, onPointEnd: _onPointEnd, getRoute, getTitle, getDialog, ...fixed} = props;
		return createPageAgent({
			...fixed,
			autoStart: false,
			iframe: () => iframeRef.current,
			chatOrigin: () => latest.current.chatOrigin,
			ask: () => {
				const {ask} = latest.current;
				return typeof ask === "function" ? ask() : ask;
			},
			labels: () => {
				const {labels} = latest.current;
				return (typeof labels === "function" ? labels() : labels) ?? {};
			},
			onControl: (request) => latest.current.onControl?.(request),
			// Left out when the host has none: having one is what says the op is supported.
			...(onPoint ? {onPoint: (request) => latest.current.onPoint?.(request)} : {}),
			onPointEnd: () => latest.current.onPointEnd?.(),
			...(getRoute ? {getRoute: () => (latest.current.getRoute ?? getRoute)()} : {}),
			...(getTitle ? {getTitle: () => (latest.current.getTitle ?? getTitle)()} : {}),
			...(getDialog ? {getDialog: () => (latest.current.getDialog ?? getDialog)()} : {}),
		});
	});
	useEffect(() => {
		agent.start();
		return () => agent.destroy();
	}, [agent]);
	const asks = typeof props.ask === "function" ? undefined : props.ask;
	useEffect(() => agent.refresh(), [agent, asks]);
	return <PageAgentContext.Provider value={agent}>{children}</PageAgentContext.Provider>;
}

/** The agent of the provider above; null without one, so a shared component works in both. */
export function usePageAgent(): PageAgent | null {
	return useContext(PageAgentContext);
}

/** Registers while mounted. `register` sees the newest options through the function it is given. */
function useRegistration<O>(id: string, options: O, register: (agent: PageAgent, live: () => O) => Unregister): void {
	const agent = usePageAgent();
	const latest = useLatest(options);
	const registerRef = useLatest(register);
	useEffect(() => agent ? registerRef.current(agent, () => latest.current) : undefined, [agent, id, latest, registerRef]);
}

/** Declares an element. Put the ref it returns on it, or pass your own as `ref`. */
export function useAgentElement<E extends Element = HTMLElement>(id: string, options: ElementOptions, ref?: RefObject<E | null>): RefObject<E | null> {
	const own = useRef<E>(null);
	const used = ref ?? own;
	useRegistration(id, options, (agent, live) => agent.registerElement(id, used, live));
	return used;
}

/** Declares a list, table, form or part of the page. It is there while its ref's element is; `null` as `ref` means it has none. */
export function useAgentRegion<E extends Element = HTMLElement>(id: string, options: RegionOptions, ref?: RefObject<E | null> | null): RefObject<E | null> {
	const own = useRef<E>(null);
	const used = ref ?? own;
	useRegistration(id, options, (agent, live) => agent.registerRegion(id, live, ref === null ? undefined : used));
	return used;
}

/** Declares a screen the agent may open. */
export function useAgentRoute(id: string, options: RouteOptions): void {
	useRegistration(id, options, (agent, live) => agent.registerRoute(id, live));
	useAnnouncedChange([options.label, options.params]);
}

/** Declares a function of the page the agent may call. */
export function useAgentFunction(name: string, options: FunctionOptions): void {
	useRegistration(name, options, (agent, live) => agent.registerFunction(name, live));
	useAnnouncedChange([options.label, options.description, options.params, options.risk]);
}

/** Declares a part of the page the agent may ask a picture of. `null` as `ref` means it has no element. */
export function useAgentLook<E extends Element = HTMLElement>(id: string, options: LookOptions, ref?: RefObject<E | null> | null): RefObject<E | null> {
	const own = useRef<E>(null);
	const used = ref ?? own;
	useRegistration(id, options, (agent, live) => agent.registerLook(id, live, ref === null ? undefined : used));
	useAnnouncedChange([options.label]);
	return used;
}

/** Declares an inline error or status line. */
export function useAgentMessage<E extends Element = HTMLElement>(options: MessageOptions = {}, ref?: RefObject<E | null>): RefObject<E | null> {
	const own = useRef<E>(null);
	const used = ref ?? own;
	useRegistration("message", options, (agent, live) => agent.registerMessage(used, live()));
	return used;
}

/** Takes a part of the page out of every snapshot and picture. */
export function useAgentRedaction<E extends Element = HTMLElement>(ref?: RefObject<E | null>): RefObject<E | null> {
	const own = useRef<E>(null);
	const used = ref ?? own;
	useRegistration("redaction", null, (agent) => agent.registerRedaction(used));
	return used;
}

/** Says that nothing inside changes anything by itself, so that no button in it asks on its own: see `registerHarmless`. */
export function useAgentHarmless<E extends Element = HTMLElement>(ref?: RefObject<E | null>): RefObject<E | null> {
	const own = useRef<E>(null);
	const used = ref ?? own;
	useRegistration("harmless", null, (agent) => agent.registerHarmless(used));
	return used;
}

/** How much is asked first inside, instead of what the provider's `ask` says for the whole app: see `registerAsk`. */
export function useAgentAsk<E extends Element = HTMLElement>(ask: PageAsks, ref?: RefObject<E | null>): RefObject<E | null> {
	const own = useRef<E>(null);
	const used = ref ?? own;
	useRegistration("ask", ask, (agent, live) => agent.registerAsk(used, live));
	return used;
}

/** What the chat was told about a route or function changed (a language switch): tell it again. */
function useAnnouncedChange(told: unknown[]): void {
	const agent = usePageAgent();
	const key = JSON.stringify(told);
	const last = useRef(key);
	useEffect(() => {
		if (last.current === key) return;
		last.current = key;
		agent?.refresh();
	}, [agent, key]);
}
