import {createControlBar, DEFAULT_LABELS, type ControlBar, type ControlBarContext, type PageAgentLabels} from "./controlBar.js";
import {clearControl, clickElement, fillControl, focusElement, holdsValue, isShown, scrollToElement, selectOption, setChecked, watchPasswords, type ActOutcome, type Hands} from "./dom.js";
import {askNow} from "./asking.js";
import {broughtBy, watchLeaving, type Leaving} from "./leaving.js";
import {createOutline, type OutlineBox} from "./outline.js";
import {Page, type DeclaredElement} from "./page.js";
import {pageEventMessage, type PageEventData} from "./pageEvent.js";
import {
	PAGE_HOST_ERRORS, PAGE_ID_PATTERN, PAGE_OPS, PAGE_TOKEN_PATTERN, PAGE_TOOL_LIMITS, pageCapabilitiesMessage, pageResultMessage, pageStopMessage,
	sanitizePageControl, sanitizePageRequest,
	type PageAsks, type PageElementOp, type PageHostError, type PageOp, type PageRequestMessage, type PageRequestOf, type PageResultMessage, type PageSnapshot,
} from "./protocol.js";
import {
	current, elementOf, PageActionError, Registry, usableParams,
	type ElementOptions, type ElementSource, type FunctionOptions, type Live, type LookOptions, type MessageOptions, type PageParamOptions,
	type RegionOptions, type RouteOptions, type Unregister,
} from "./registry.js";
import {hideSecrets} from "./secretText.js";
import {all, focusedOf} from "./nodes.js";
import {BUSY_MAX_MS, SETTLE_MAX_MS, SETTLE_QUIET_MS, UNTOLD_MAX_MS, UNTOLD_QUIET_MS, waitForSettle} from "./settle.js";
import {openTabIdentity, randomToken, type TabIdentity} from "./tab.js";
import {createWarn, isDevelopment, type Warn} from "./warnings.js";

export interface PointRequest {
	target: string;
	element: Element;
	/** The label you declared. */
	label: string;
	title?: string;
	/** The agent's words: show them as text, never as HTML. */
	text: string;
}
export interface ControlRequest {
	/** The agent is using the page: show who is in control, and a way to stop. */
	active: boolean;
	open?: boolean;
	minimize?: boolean;
}

export interface PageAgentOptions {
	/** The chat's iframe. Give this or `getChatWindow`. */
	iframe?: HTMLIFrameElement | (() => HTMLIFrameElement | null);
	getChatWindow?: () => Window | null | undefined;
	/** The chat's exact origin (`https://chat.example.com`), or a function when it is known later. */
	chatOrigin: string | (() => string | null | undefined);
	/**
	 * Whether the SDK finds the page's text, links, fields and buttons by itself (default). Mark what is private with
	 * `data-agent-redact`. False leaves the agent only what you declare.
	 */
	automatic?: boolean;
	/**
	 * How much the agent may do without asking the person. `important` (default): it asks before it saves, sends, deletes or
	 * pays. `never`: it does everything at once, but for what you marked with a risk. `always`: it also asks before it first uses
	 * the page, and for each button that nothing explains. For a part of the page: `registerAsk`. Your company's settings in
	 * AutoTalk and the person can only want more questions.
	 */
	ask?: PageAsks | (() => PageAsks | undefined);
	/** The only ids that `data-guide` attributes may declare. */
	attributeIds?: readonly string[];
	/** Narrows what the agent may ask at all, e.g. `["snapshot", "point"]` for a read-only page. */
	ops?: readonly PageOp[];
	/** Names of the page events you send, for the agent to wait on. */
	events?: readonly string[];
	/** Shows your own highlight. Answer false when it could not. Without it a plain frame is drawn, or none when `automatic` is false. */
	onPoint?: (request: PointRequest) => unknown;
	/** Take your highlight away: the agent moved on, or the person stopped it. */
	onPointEnd?: () => void;
	/** The chat asks to be opened or minimized, or the agent started or stopped using the page. */
	onControl?: (request: ControlRequest) => void;
	/** True for the built-in bar (default), false when `onControl` shows your own, or a function that makes one. */
	controlBar?: boolean | ((context: ControlBarContext) => ControlBar);
	labels?: Partial<PageAgentLabels> | (() => Partial<PageAgentLabels>);
	/** `page` also reads every visible `role="alert"` and `role="status"`; `declared` (default) only those you register. */
	messages?: "declared" | "page";
	/** The page's path, when it is not `location.pathname` (a hash router). */
	getRoute?: () => string;
	getTitle?: () => string;
	/** The open dialog's name, null when none. Without it an open modal is only called "open". */
	getDialog?: () => string | null;
	/** Your own chat panel around the iframe: a press there is not the person taking over the page. */
	ownUi?: readonly ElementSource[];
	/** Warnings for the developer; on outside production builds. */
	dev?: boolean;
	/** False waits for `start()`. */
	autoStart?: boolean;
}

export interface PageAgent {
	registerElement(id: string, element: ElementSource, options: Live<ElementOptions>): Unregister;
	registerRegion(id: string, options: Live<RegionOptions>, element?: ElementSource): Unregister;
	registerRoute(id: string, options: Live<RouteOptions>): Unregister;
	registerFunction(name: string, options: Live<FunctionOptions>): Unregister;
	registerLook(id: string, options: Live<LookOptions>, element?: ElementSource): Unregister;
	/** An inline error or status line the agent may read while it is shown. */
	registerMessage(element: ElementSource, options?: MessageOptions): Unregister;
	/** Takes a part of the page out of every snapshot and picture. */
	registerRedaction(element: ElementSource): Unregister;
	/**
	 * Nothing inside changes anything by itself: a filter, or answers that count once a button is pressed. The one permission per
	 * chat covers it, where each button would ask the first time. What says that it saves, sends or deletes still asks.
	 */
	registerHarmless(element: ElementSource): Unregister;
	/**
	 * How much is asked first inside this part of the page, instead of what `ask` says for the whole app. The closest one counts. A
	 * dialog or menu that a button in it opens belongs to it, wherever it is drawn, when it is a `<dialog>` or has such a role. For
	 * what else is laid over the page the strictest that your code says anywhere counts.
	 */
	registerAsk(element: ElementSource, ask: Live<PageAsks>): Unregister;
	/** Sends a `pageEvent` to the chat. */
	emitEvent(name: string, data?: PageEventData): void;
	/** Notes an event you already send yourself, for the answer of the action that caused it. */
	recordEvent(name: string): void;
	/** Sends the capabilities again: for a chat that was ready before the agent started. */
	announce(): void;
	/** A route's or function's label, or what `ask` answers, changed: sends the capabilities if they differ from the last ones. */
	refresh(): void;
	/** The person's Stop, for your own control bar. */
	stop(): void;
	/** What the agent would see now, or in one part of a long page (`page-2`): for your tests. */
	snapshot(options?: {region?: string}): PageSnapshot;
	readonly tabId: string | null;
	start(): void;
	/** Stops listening. Registrations stay, and `start()` works again. */
	destroy(): void;
}

type Answer = Pick<PageResultMessage, "ok" | "error" | "reason" | "snapshot" | "untold" | "image"> & {value?: unknown};
type AbortCode = Extract<PageHostError, "user_interrupted" | "stopped" | "failed">;

const PUBLISH_DELAY_MS = 50;
const MAX_WAITING = 20;
const REMEMBERED_RESULTS = 200;
/** However late a deadline the chat names, one request never holds the queue longer. */
const MAX_RUN_MS = 60_000;
/** Kept free before the deadline, so the answer can still arrive. */
const ANSWER_MARGIN_MS = 250;
/** What Stop refuses until the chat takes control again. Reading and pointing stay possible. */
const WRITES: ReadonlySet<PageOp> = new Set(["navigate", "fill", "act", "call"]);
/** What can load a new page. */
const LEAVES: ReadonlySet<PageOp> = new Set(["navigate", "act", "call"]);
/** What the person's own click or key interrupts. */
const INTERRUPTIBLE: ReadonlySet<PageOp> = new Set(["fill", "act", "call"]);

const DEFAULT_HANDLERS: Record<PageElementOp, (el: Element, value: string | undefined, hands: Hands) => ActOutcome> = {
	click: clickElement,
	open: clickElement,
	fill: (el, value) => fillControl(el, value ?? ""),
	select: selectOption,
	check: setChecked,
	clear: clearControl,
	focus: focusElement,
	scroll: scrollToElement,
};

function exactOrigin(value: string | null | undefined): string | null {
	if (!value) return null;
	try {
		const url = new URL(value);
		return (url.protocol === "https:" || url.protocol === "http:") && url.origin === value ? value : null;
	} catch {
		return null;
	}
}

/** `value` as a number or a yes/no; null when it doesn't read as one. */
function asType(value: unknown, type: "string" | "number" | "boolean"): string | number | boolean | null {
	if (type === "string") return typeof value === "number" || typeof value === "boolean" ? String(value) : null;
	if (typeof value !== "string") return null;
	if (type === "boolean") return value === "true" ? true : value === "false" ? false : null;
	return /^-?\d+(\.\d+)?$/u.test(value) ? Number(value) : null;
}

function busyParts(): Set<Element> {
	return new Set(all(document, "[aria-busy=\"true\"]"));
}

/** The elements a request is about. */
function usedBy(request: PageRequestMessage): string[] {
	if (request.op === "fill") return request.args.fields.map(({target}) => target);
	return request.op === "act" && typeof request.target === "string" ? [request.target] : [];
}

class Running {
	readonly controller = new AbortController();
	readonly events = new Set<string>();
	/** Whether any of the host's code was run: what an interruption may have left behind. */
	acted = false;
	code: AbortCode = "failed";
	reason = "";
	/** Throws when the settled page did not keep what was done. */
	recheck: () => void = () => {};
	/** Something was used that no code of the page's answers for: only the page can show when that is over. */
	untold = false;
	/** The parts that were busy before it: some pages leave one so for ever. */
	busyBefore: ReadonlySet<Element> = new Set();
	constructor(readonly op: PageOp) {}

	/** A write that began: from here on nobody can say that nothing was done. */
	get started(): boolean {
		return this.acted && WRITES.has(this.op);
	}

	abort(code: AbortCode, reason: string): void {
		if (this.controller.signal.aborted) return;
		this.code = code;
		this.reason = reason;
		this.controller.abort();
	}
	/** Throws when the request was aborted. */
	check(): void {
		if (!this.controller.signal.aborted) return;
		// Stopped or out of time once it began: the page's own work may still go through.
		const code = this.code !== "user_interrupted" && this.started ? "unknown_outcome" : this.code;
		throw new PageActionError(code, `${this.reason}${this.acted ? " Part of it may already be done." : ""}`);
	}
	/** Runs the host's code, but stops waiting for it once the request is aborted. */
	async race<T>(run: () => T | Promise<T>): Promise<T> {
		this.check();
		this.acted = true;
		let onAbort = () => {};
		const aborted = new Promise<never>((_resolve, reject) => {
			onAbort = () => {
				try {
					this.check();
				} catch (error) {
					reject(error);
				}
			};
			this.controller.signal.addEventListener("abort", onAbort);
		});
		try {
			return await Promise.race([Promise.resolve(run()), aborted]);
		} finally {
			this.controller.signal.removeEventListener("abort", onAbort);
		}
	}
}

class Agent implements PageAgent {
	private readonly registry: Registry;
	private readonly warn: Warn;
	private readonly dev: boolean;
	private readonly series = randomToken();
	private page: Page | null = null;
	private tab: TabIdentity | null = null;
	private bar: ControlBar | null = null;
	private outline: OutlineBox | null = null;
	private unwatch: () => void = () => {};
	/** Whether the frame on the page is of a card in the chat, not of something the agent points at. */
	private marks = false;
	private ready = false;
	/** The request that loaded this page. */
	private broughtBy: string | null = null;
	private lastCapabilities = "";
	private publishTimer: ReturnType<typeof setTimeout> | undefined;
	private running: Running | null = null;
	private waiting = 0;
	private queue: Promise<void> = Promise.resolve();
	private readonly results = new Map<string, Promise<PageResultMessage>>();
	/** The person pressed Stop, and the chat has not taken control again since. */
	private halted = false;
	/** Counts Stops: a request that was waiting when one came is refused even if control is back by its turn. */
	private stops = 0;

	constructor(private readonly options: PageAgentOptions) {
		if (typeof options.chatOrigin === "string" && !exactOrigin(options.chatOrigin)) {
			throw new Error("[page-sdk] chatOrigin must be the chat's exact http(s) origin, without a path");
		}
		if (!options.iframe && !options.getChatWindow) throw new Error("[page-sdk] give the chat's iframe, or getChatWindow");
		this.dev = options.dev ?? isDevelopment();
		this.warn = createWarn(this.dev);
		this.registry = new Registry(this.warn, () => this.schedulePublish());
	}

	// ── Declaring ──

	registerElement(id: string, element: ElementSource, options: Live<ElementOptions>): Unregister {
		return this.registry.addElement(id, element, options);
	}
	registerRegion(id: string, options: Live<RegionOptions>, element?: ElementSource): Unregister {
		return this.registry.addRegion(id, element, options);
	}
	registerRoute(id: string, options: Live<RouteOptions>): Unregister {
		return this.registry.addRoute(id, options);
	}
	registerFunction(name: string, options: Live<FunctionOptions>): Unregister {
		return this.registry.addFunction(name, options);
	}
	registerLook(id: string, options: Live<LookOptions>, element?: ElementSource): Unregister {
		return this.registry.addLook(id, element, options);
	}
	registerMessage(element: ElementSource, options: MessageOptions = {}): Unregister {
		return this.registry.addMessage(element, options);
	}
	registerHarmless(element: ElementSource): Unregister {
		return this.registry.addHarmless(element);
	}
	registerAsk(element: ElementSource, ask: Live<PageAsks>): Unregister {
		return this.registry.addAsk(element, ask);
	}
	registerRedaction(element: ElementSource): Unregister {
		return this.registry.addRedaction(element);
	}

	// ── Life ──

	get tabId(): string | null {
		return this.tab?.id ?? null;
	}

	start(): void {
		if (this.page) return;
		this.broughtBy ??= broughtBy();
		this.page = new Page(this.registry, {
			doc: document,
			attributeIds: new Set((this.options.attributeIds ?? []).filter((id) => PAGE_ID_PATTERN.test(id))),
			messages: this.options.messages ?? "declared",
			...(this.options.getRoute ? {getRoute: this.options.getRoute} : {}),
			...(this.options.getTitle ? {getTitle: this.options.getTitle} : {}),
			...(this.options.getDialog ? {getDialog: this.options.getDialog} : {}),
			ask: () => this.asks(),
			chatFrame: () => this.chatFrame(),
			ownUi: () => this.ownUi(),
		}, this.warn, `${this.series}`);
		const {controlBar = true} = this.options;
		if (controlBar) {
			this.bar = (typeof controlBar === "function" ? controlBar : (context: ControlBarContext) => createControlBar(document, context))({
				stop: () => this.stop(),
				labels: () => ({...DEFAULT_LABELS, ...(this.options.labels ? current(this.options.labels) : {})}),
			});
		}
		this.outline = createOutline(document, () => this.chatWindow() !== null);
		const unwatch = [watchPasswords(document), this.page.watch(this.automatic)];
		this.unwatch = () => unwatch.forEach((end) => end());
		window.addEventListener("message", this.onMessage);
		this.tab = openTabIdentity(() => this.publish());
		this.schedulePublish();
	}

	destroy(): void {
		if (!this.page) return;
		window.removeEventListener("message", this.onMessage);
		this.unwatch();
		clearTimeout(this.publishTimer);
		this.running?.abort("stopped", "The page closed its assistant.");
		this.stops += 1;
		this.bar?.hide();
		this.bar = null;
		this.outline?.hide();
		this.outline = null;
		this.tab?.stop();
		this.tab = null;
		this.page = null;
		this.ready = false;
		this.halted = false;
		this.lastCapabilities = "";
	}

	// ── The chat's window ──

	private origin(): string | null {
		const {chatOrigin} = this.options;
		return exactOrigin(typeof chatOrigin === "function" ? chatOrigin() : chatOrigin);
	}
	private chatWindow(): Window | null {
		const {iframe, getChatWindow} = this.options;
		if (getChatWindow) return getChatWindow() ?? null;
		return (typeof iframe === "function" ? iframe() : iframe)?.contentWindow ?? null;
	}
	private chatFrame(): Element | null {
		const {iframe} = this.options;
		if (iframe) return typeof iframe === "function" ? iframe() : iframe;
		const chat = this.chatWindow();
		return chat ? (all(document, "iframe") as HTMLIFrameElement[]).find((frame) => frame.contentWindow === chat) ?? null : null;
	}
	private ownUi(): Element[] {
		return [this.chatFrame(), this.bar?.element ?? null, this.outline?.element ?? null, ...(this.options.ownUi ?? []).map(elementOf)].filter((el): el is Element => el !== null);
	}
	private post(message: object | null): void {
		const origin = this.origin();
		if (message && origin && this.page) this.chatWindow()?.postMessage(message, origin);
	}

	/** The request whose mark the host shows now. */
	private pointed: string | null = null;

	/** Only reads what is the SDK's own; the host's listeners for the older bridge get every message as before. */
	private readonly onMessage = (event: MessageEvent): void => {
		const chat = this.chatWindow();
		if (!chat || event.source !== chat || event.origin !== this.origin()) return;
		const type = (event.data as {type?: unknown} | null)?.type;
		if (type === "widgetReady") {
			// A chat that (re)loaded knows nothing yet, and controls nothing.
			this.halted = false;
			this.bar?.hide();
			this.mark(null);
			this.announce();
		} else if (type === "pageControl") {
			this.control(event.data);
		} else if (type === "pageRequest") {
			void this.receive(event.data);
		} else if (type === "guideClear") {
			// The older bridge's message, shared with guides: only the mark this agent asked for is ended here.
			const {guideId} = event.data as {guideId?: unknown};
			if (this.pointed !== null && (guideId === undefined || guideId === this.pointed)) this.endPoint();
		}
	};

	private endPoint(): void {
		if (this.pointed === null) return;
		this.pointed = null;
		if (this.options.onPoint) this.options.onPointEnd?.();
		else this.outline?.hide();
	}

	// ── Capabilities ──

	announce(): void {
		this.ready = true;
		this.lastCapabilities = "";
		this.schedulePublish();
	}

	refresh(): void {
		this.schedulePublish();
	}

	private ops(): PageOp[] {
		const able: Record<PageOp, boolean> = {
			// Steady across screens, whatever is mounted now: the agent's tools must not come and go with a route.
			snapshot: true,
			fill: true,
			act: true,
			point: this.options.onPoint !== undefined || this.automatic,
			navigate: this.registry.routes.all().length > 0,
			call: this.registry.functions.all().length > 0,
			look: this.registry.looks.all().length > 0,
		};
		return PAGE_OPS.filter((op) => able[op] && (this.options.ops?.includes(op) ?? true));
	}

	private schedulePublish(): void {
		if (!this.page) return;
		clearTimeout(this.publishTimer);
		this.publishTimer = setTimeout(() => {
			if (this.dev) this.page?.checkDeclarations(this.automatic);
			this.publish();
		}, PUBLISH_DELAY_MS);
	}

	private publish(): void {
		const {tab} = this;
		if (!this.ready || !tab) return;
		void tab.ready.then(() => {
			if (this.tab !== tab || !this.ready) return;
			const asks = this.asks();
			const params = (list: readonly PageParamOptions[] | undefined) => usableParams(list).map(({name, label, required}) => ({name, label, required: required === true}));
			const message = pageCapabilitiesMessage({
				tabId: tab.id,
				ops: this.ops(),
				...(this.automatic ? {automatic: true as const} : {}),
				...(asks ? {ask: asks} : {}),
				routes: this.registry.routes.all().map(({id, options}) => {
					const route = current(options);
					return {id, label: route.label, params: params(route.params)};
				}),
				functions: this.registry.functions.all().map(({id, options}) => {
					const fn = current(options);
					return {name: id, label: fn.label, description: fn.description, params: params(fn.params), risk: fn.risk === "none" ? "none" as const : "confirm" as const};
				}),
				looks: this.registry.looks.all().map(({id, options}) => ({id, label: current(options).label})),
				events: [...(this.options.events ?? [])],
			});
			if (!message) {
				this.warn("capabilities", "The page declares no op, or more than 16 KB of routes and functions: nothing was sent to the chat.");
				return;
			}
			const text = JSON.stringify(message);
			if (text === this.lastCapabilities) return;
			this.lastCapabilities = text;
			this.post(message);
		});
	}

	// ── Control and Stop ──

	private control(data: unknown): void {
		const message = sanitizePageControl(data);
		if (!message) return;
		const {type: _type, v: _v, mark, ...request} = message;
		if (mark !== undefined) this.mark(mark);
		if (message.active) {
			this.halted = false;
			this.bar?.show();
		} else {
			this.bar?.hide();
		}
		this.notifyControl(request);
	}
	/** Outlines what a card in the chat asks about, so that the person sees which one it is; null when it is answered. */
	private mark(id: string | null): void {
		const {page} = this;
		const element = id !== null && page ? page.lookUp(id, this.automatic) : null;
		if (page && element && !element.secret && page.isReachable(element.el)) {
			this.outline?.show(element.el);
			this.marks = true;
		} else if (this.marks) {
			this.outline?.hide();
			this.marks = false;
		}
	}
	private notifyControl(request: ControlRequest): void {
		try {
			this.options.onControl?.(request);
		} catch (error) {
			console.error("[page-sdk] onControl failed", error);
		}
	}

	stop(): void {
		if (!this.page) return;
		this.halted = true;
		this.stops += 1;
		this.running?.abort("stopped", "The person pressed Stop.");
		this.post(pageStopMessage());
		this.bar?.hide();
		this.notifyControl({active: false});
	}

	emitEvent(name: string, data?: PageEventData): void {
		const message = pageEventMessage(name, data);
		if (!message) {
			this.warn(`event:${name}`, `"${name}" is not a usable event name.`);
			return;
		}
		if (this.ready) this.post(message);
		this.recordEvent(name);
	}
	recordEvent(name: string): void {
		if (!this.options.events?.includes(name)) this.warn(`event-list:${name}`, `The event "${name}" is not in \`events\`: the agent does not know it can wait for it.`);
		this.running?.events.add(name);
	}

	private asks(): PageAsks | undefined {
		return askNow(this.options.ask, (key, text) => this.warn(key, text));
	}
	private get automatic(): boolean {
		return this.options.automatic !== false;
	}
	snapshot(options: {region?: string} = {}): PageSnapshot {
		const {page} = this;
		if (!page) throw new Error("[page-sdk] start() first");
		const before = page.automatic;
		page.automatic = this.automatic;
		try {
			return page.snapshot(options);
		} finally {
			page.automatic = before;
		}
	}

	// ── Requests ──

	private async receive(data: {requestId?: unknown}): Promise<void> {
		// What `ask` answers can have changed with nobody saying so.
		this.schedulePublish();
		const {requestId} = data;
		if (typeof requestId !== "string" || !PAGE_TOKEN_PATTERN.test(requestId)) return;
		// Before anything else: a repeated id never runs again, whatever it asks this time.
		let result = this.results.get(requestId);
		if (!result) {
			result = this.enqueue(requestId, sanitizePageRequest(data));
			this.results.set(requestId, result);
			for (const old of this.results.keys()) {
				if (this.results.size <= REMEMBERED_RESULTS) break;
				this.results.delete(old);
			}
		}
		this.post(await result);
	}

	private enqueue(requestId: string, request: PageRequestMessage | null): Promise<PageResultMessage> {
		const answer = (body: Answer, events?: Iterable<string>): PageResultMessage => {
			const names = [...(events ?? [])];
			return pageResultMessage({requestId, ...body, route: route(), ...(names.length ? {events: names} : {})})!;
		};
		// The host's code: when it throws, the answer goes without a route, and the queue goes on.
		const route = (): string => {
			try {
				const path = this.page?.route() ?? "";
				return request?.automatic ? hideSecrets(path) : path;
			} catch (error) {
				console.error("[page-sdk] getRoute failed", error);
				return "";
			}
		};
		// Answered, so the chat need not wait out its deadline.
		if (!request) return Promise.resolve(answer({ok: false, error: "failed", reason: "The request was malformed."}));
		if (this.waiting >= MAX_WAITING) return Promise.resolve(answer({ok: false, error: "failed", reason: "Too many requests at once."}));
		this.waiting += 1;
		const {stops} = this;
		const result = this.queue.then(async () => {
			const running = new Running(request.op);
			this.running = running;
			try {
				return answer(await this.perform(request, running, stops), running.events);
			} catch (error) {
				return answer(this.refusal(error, running));
			} finally {
				this.running = null;
				this.waiting -= 1;
			}
		});
		this.queue = result.then(() => undefined);
		return result;
	}

	private async perform(request: PageRequestMessage, running: Running, stops: number): Promise<Answer> {
		const {page} = this;
		if (!page) return {ok: false, error: "failed", reason: "The page closed its assistant."};
		const left = request.deadlineAt - Date.now();
		if (left <= 0) return {ok: false, error: "failed", reason: "The time for this request was over before it could run."};
		const writes = WRITES.has(request.op);
		if (writes && (this.halted || stops !== this.stops)) return {ok: false, error: "stopped", reason: "The person pressed Stop."};
		if (!this.ops().includes(request.op)) return {ok: false, error: "page_unsupported"};
		// One request at a time, so this holds until its answer is written.
		page.automatic = this.automatic && request.automatic === true;

		const until = Date.now() + Math.min(Math.max(left - ANSWER_MARGIN_MS, left / 2), MAX_RUN_MS);
		const timer = setTimeout(() => running.abort("failed", "It did not finish in time."), until - Date.now());
		const release = INTERRUPTIBLE.has(request.op) ? this.watchPerson(running) : () => {};
		if (writes && page.automatic) running.busyBefore = busyParts();
		const leaving: Leaving | null = LEAVES.has(request.op) ? watchLeaving(request.requestId) : null;
		let answer: Answer;
		try {
			try {
				answer = {ok: true, ...await this.dispatch(page, request, running)};
			} catch (error) {
				answer = this.refusal(error, running);
				// Should the page load anew by itself now, that is no answer to this.
				leaving?.end();
			}
			if (writes) {
				try {
					if (!running.controller.signal.aborted) await this.settle(page, running, until);
					// The browser is on its way to another page: this one has nothing more to say. The next one answers.
					if (leaving?.started()) await leaving.stays(until - Date.now(), running.controller.signal);
					if (answer.ok) {
						try {
							// Taken over while settling: what was done is done, but the agent must stop here. Only settling cut
							// short by the deadline is no error: the host's code had already ended.
							if (running.code !== "failed") running.check();
							running.recheck();
						} catch (error) {
							answer = this.refusal(error, running);
						}
					}
					// A fill is looked at again; of anything else, nobody but the page can say.
					if (answer.ok && request.op === "act" && running.untold) answer.untold = true;
					answer.snapshot = page.snapshot({used: usedBy(request)});
				} catch (error) {
					console.error(`[page-sdk] the page could not be read after "${request.op}"`, error);
					// A refusal still says what it said: nothing ran.
					if (answer.ok) answer = {ok: false, error: "unknown_outcome", reason: "It ran, but the page could not be read after it."};
				}
			}
		} finally {
			release();
			leaving?.end();
			clearTimeout(timer);
		}
		return answer;
	}

	private async settle(page: Page, running: Running, until: number): Promise<void> {
		const bar = this.bar?.element ?? null;
		const frame = this.chatFrame();
		const left = until - Date.now();
		const untold = page.automatic && running.untold;
		await waitForSettle(document, {
			quietMs: untold ? UNTOLD_QUIET_MS : SETTLE_QUIET_MS,
			maxMs: Math.min(untold ? UNTOLD_MAX_MS : SETTLE_MAX_MS, left),
			...(page.automatic ? {busyMs: Math.min(BUSY_MAX_MS, left), isBusy: () => [...busyParts()].some((el) => !running.busyBefore.has(el) && isShown(el))} : {}),
			signal: running.controller.signal,
			ignore: (node) => (bar?.contains(node) ?? false) || node === frame,
		});
	}

	private refusal(error: unknown, running: Running): Answer {
		if (error instanceof PageActionError && PAGE_HOST_ERRORS.includes(error.code)) return {ok: false, error: error.code, ...(error.reason ? {reason: error.reason} : {})};
		// The error's own words may hold anything: they stay in the console.
		console.error(`[page-sdk] the page's code failed during "${running.op}"`, error);
		return running.started
			? {ok: false, error: "unknown_outcome", reason: "The page's own code failed. Part of it may already be done."}
			: {ok: false, error: "failed", reason: "The page's own code failed."};
	}

	/** The person touching the page takes it back. Events the page's scripts make are not trusted, so they don't count. */
	private watchPerson(running: Running): () => void {
		const onInput = (event: Event) => {
			if (!event.isTrusted) return;
			const path = event.composedPath();
			if (this.ownUi().some((el) => path.includes(el))) return;
			running.abort("user_interrupted", "The person used the page meanwhile.");
		};
		window.addEventListener("pointerdown", onInput, true);
		window.addEventListener("keydown", onInput, true);
		return () => {
			window.removeEventListener("pointerdown", onInput, true);
			window.removeEventListener("keydown", onInput, true);
		};
	}

	private async dispatch(page: Page, request: PageRequestMessage, running: Running): Promise<Partial<Answer>> {
		switch (request.op) {
			case "snapshot":
				if (request.args.after !== undefined) {
					if (request.args.after !== this.broughtBy) throw new PageActionError("unknown_outcome", "Nobody knows how that ended: this page was not loaded by it.");
					// It may still be drawing itself.
					running.untold = true;
					await this.settle(page, running, request.deadlineAt - ANSWER_MARGIN_MS);
				}
				if (request.args.region !== undefined && !page.region(request.args.region) && !page.isPart(request.args.region)) throw new PageActionError("unknown_target");
				return {snapshot: page.snapshot(request.args)};
			case "point": return this.point(page, request, running);
			case "navigate": return this.navigate(page, request, running);
			case "fill": return this.fill(page, request, running);
			case "act": return this.act(page, request, running);
			case "call": return this.call(page, request, running);
			case "look": return this.look(page, request, running);
		}
	}

	private async point(page: Page, {requestId, target, args}: PageRequestOf<"point">, running: Running): Promise<Partial<Answer>> {
		const element = page.element(target);
		if (!element) throw new PageActionError("unknown_target");
		if (!page.isReachable(element.el)) throw new PageActionError("element_hidden");
		const {onPoint} = this.options;
		if (onPoint) {
			const shown = await running.race(() => onPoint({target, element: element.el, label: element.label, ...args}));
			if (shown === false) throw new PageActionError("failed", "The page could not show the mark.");
		} else {
			this.outline?.show(element.el, args);
			this.marks = false;
		}
		this.pointed = requestId;
		return {};
	}

	/** A request may leave its snapshot out for a route or a function, never for a field or a button (`needed`). */
	private checkPlace(page: Page, snapshotId: string | undefined, needed: boolean): void {
		if (snapshotId === undefined) {
			if (needed) throw new PageActionError("stale_snapshot", "Take a snapshot first.");
			return;
		}
		if (page.isPlaceStale(snapshotId)) throw new PageActionError("stale_snapshot", "The page changed since that snapshot.");
	}

	/** The parameters as declared. They arrive as text, so a number or a yes/no is read from its text. */
	private readParams<T extends string | number | boolean | null>(declared: readonly PageParamOptions[] | undefined, given: Record<string, T>): Record<string, T | number | boolean> {
		const params = usableParams(declared);
		for (const name of Object.keys(given)) {
			if (!params.some((param) => param.name === name)) throw new PageActionError("value_rejected", `There is no parameter "${name}".`);
		}
		const read: Record<string, T | number | boolean> = {...given};
		for (const {name, required, type} of params) {
			const value = given[name];
			if (value === undefined || value === null || value === "") {
				if (required) throw new PageActionError("value_rejected", `"${name}" is required.`);
			} else if (type && typeof value !== type) {
				const typed = asType(value, type);
				if (typed === null) throw new PageActionError("value_rejected", `"${name}" must be a ${type}.`);
				read[name] = typed as T | number | boolean;
			}
		}
		return read;
	}

	private checkConfirmed(risk: string, confirmed: true | undefined): void {
		if (risk !== "none" && confirmed !== true) throw new PageActionError("op_not_allowed", "This needs the person's confirmation.");
	}

	private async navigate(page: Page, request: PageRequestOf<"navigate">, running: Running): Promise<Partial<Answer>> {
		const entry = this.registry.routes.get(request.target);
		if (!entry) throw new PageActionError("unknown_target");
		const route = current(entry.options);
		// A route takes text: its declared types are only checked.
		this.readParams(route.params, request.args.params);
		this.checkPlace(page, request.snapshotId, false);
		await running.race(() => route.navigate(request.args.params, {signal: running.controller.signal}));
		return {};
	}

	private async call(page: Page, request: PageRequestOf<"call">, running: Running): Promise<Partial<Answer>> {
		const entry = this.registry.functions.get(request.target);
		if (!entry) throw new PageActionError("unknown_target");
		const fn = current(entry.options);
		this.checkConfirmed(fn.risk === "none" ? "none" : "confirm", request.args.confirmed);
		const params = this.readParams(fn.params, request.args.params);
		this.checkPlace(page, request.snapshotId, false);
		return {value: await running.race(() => fn.run(params, {signal: running.controller.signal}))};
	}

	private async look(page: Page, request: PageRequestOf<"look">, running: Running): Promise<Partial<Answer>> {
		const entry = this.registry.looks.get(request.target);
		if (!entry) throw new PageActionError("unknown_target");
		const element = elementOf(entry.source);
		if (entry.source && (!element || !page.isReachable(element))) throw new PageActionError("element_hidden");
		const image = await running.race(() => current(entry.options).capture({element, redact: page.redactedWithin(element), signal: running.controller.signal}));
		// The builder drops a picture of another kind or size; an answer without one would look like success.
		if (!pageResultMessage({requestId: request.requestId, ok: true, image})?.image) {
			throw new PageActionError("failed", `The picture must be a PNG, JPEG or WebP of at most ${PAGE_TOOL_LIMITS.imageBytes / 1024 / 1024} MB.`);
		}
		return {image};
	}

	/** Every check for one element, in order; the element when all pass. Run again right before it is used. */
	private checkElement(page: Page, id: string, op: PageElementOp, confirmed: true | undefined): DeclaredElement {
		const element = page.element(id);
		if (!element) throw new PageActionError("unknown_target");
		if (element.secret) throw new PageActionError("secret_field");
		if (!element.ops.includes(op)) throw new PageActionError("op_not_allowed");
		this.checkConfirmed(element.risk, confirmed);
		if (!page.isReachable(element.el)) throw new PageActionError("element_hidden");
		return element;
	}
	private checkEnabled(page: Page, element: DeclaredElement, op: PageElementOp): void {
		if (op !== "scroll" && page.stateOf(element)?.disabled) throw new PageActionError("element_disabled");
	}
	private async runElement(page: Page, element: DeclaredElement, op: PageElementOp, value: string | undefined, running: Running): Promise<void> {
		const {signal} = running.controller;
		const handler = element.handlers[op];
		if (handler || (op !== "focus" && op !== "scroll")) page.uses(element.el);
		if (handler) {
			await page.acts(() => running.race(() => handler({element: element.el, signal, ...(value !== undefined ? {value} : {})})));
			return;
		}
		// A choice that is private was never offered.
		if (element.found && op === "select" && !page.stateOf(element)?.options?.some((option) => option.value === value)) throw new PageActionError("value_rejected", "There is no such option.");
		// Of a box that is not drawn, the label is what people see, and the box what is ticked.
		const el = op === "check" && element.found ? element.found.of : element.el;
		if (op !== "focus" && op !== "scroll") running.untold = true;
		const refused = await page.acts(() => running.race(() => DEFAULT_HANDLERS[op](el, value, {keepFocus: focusedOf(document) === this.chatFrame()})));
		if (refused) throw new PageActionError(refused.error, refused.reason);
	}

	private async fill(page: Page, {snapshotId, args}: PageRequestOf<"fill">, running: Running): Promise<Partial<Answer>> {
		const named = (target: string, run: () => void) => {
			try {
				run();
			} catch (error) {
				if (!(error instanceof PageActionError) || error.code === "stopped" || error.code === "user_interrupted") throw error;
				throw new PageActionError(error.code, `${target}: ${error.reason || error.code}`);
			}
		};
		// Every field is checked before the first one is touched: a refused form stays as it was.
		for (const {target} of args.fields) {
			named(target, () => {
				// A secret is named as one even when the page moved on.
				if (page.element(target)?.secret) throw new PageActionError("secret_field");
			});
		}
		this.checkPlace(page, snapshotId, true);
		const records = new Map<string, string>();
		for (const {target} of args.fields) {
			named(target, () => {
				const element = this.checkElement(page, target, "fill", args.confirmed);
				if (element.found?.record) records.set(target, element.found.same);
				if (page.isElementStale(snapshotId!, element)) throw new PageActionError("stale_snapshot");
				this.checkEnabled(page, element, "fill");
			});
		}
		let filled = 0;
		for (const {target, value} of args.fields) {
			try {
				// Filling one field can hide, disable or replace the next, or put another record in its row.
				const element = this.checkElement(page, target, "fill", args.confirmed);
				if (records.has(target) && element.found?.same !== records.get(target)) throw new PageActionError("stale_snapshot");
				this.checkEnabled(page, element, "fill");
				await this.runElement(page, element, "fill", value, running);
			} catch (error) {
				if (!(error instanceof PageActionError)) throw error;
				// With another field filled, "nothing was done" is no longer true.
				throw new PageActionError(error.code === "failed" && filled ? "unknown_outcome" : error.code, `${target}: ${error.reason || error.code} (${filled} of ${args.fields.length} fields were filled)`);
			}
			filled += 1;
		}
		// The last value given to a field is the one it must hold.
		running.recheck = () => this.checkKept(page, new Map(args.fields.map(({target, value}) => [target, value])));
		return {};
	}

	/**
	 * A controlled input can put its own value back a moment after it was filled. A field that is gone or hidden by now (the
	 * form moved on) can't be read, and one with its own `fill` handler is the host's to check.
	 */
	private checkKept(page: Page, fields: ReadonlyMap<string, string>): void {
		const lost = [...fields].filter(([target, value]) => {
			const element = page.element(target);
			return element && !element.secret && !element.handlers.fill && page.isReachable(element.el) && !holdsValue(element.el, value);
		});
		if (lost.length) throw new PageActionError("value_rejected", `${lost.map(([target]) => target).join(", ")}: the page kept another value.`);
	}

	private async act(page: Page, {target, snapshotId, args}: PageRequestOf<"act">, running: Running): Promise<Partial<Answer>> {
		if (typeof target !== "string") return this.actOnRow(page, target, snapshotId, args, running);
		if (page.element(target)?.secret) throw new PageActionError("secret_field");
		this.checkPlace(page, snapshotId, true);
		const element = this.checkElement(page, target, args.op, args.confirmed);
		if (page.isElementStale(snapshotId!, element)) throw new PageActionError("stale_snapshot", "This element changed since that snapshot.");
		this.checkEnabled(page, element, args.op);
		await this.runElement(page, element, args.op, args.value, running);
		return {};
	}

	private async actOnRow(
		page: Page, target: {region: string; rowKey: string}, snapshotId: string | undefined, args: PageRequestOf<"act">["args"], running: Running,
	): Promise<Partial<Answer>> {
		this.checkPlace(page, snapshotId, true);
		const region = page.region(target.region);
		// Only a row the page itself lists now; the key is compared, never looked up in the document.
		const row = region && page.rowsOf(region.options, PAGE_TOOL_LIMITS.rows, region.el).rows.find((entry) => entry.key === target.rowKey);
		if (!region || !row) throw new PageActionError("unknown_target");
		const handler = region.options.rowActions?.[args.op];
		if (!row.ops.includes(args.op) || !handler) throw new PageActionError("op_not_allowed");
		this.checkConfirmed(row.risk, args.confirmed);
		if (region.el && !page.isReachable(region.el)) throw new PageActionError("element_hidden");
		if (page.isRowStale(snapshotId!, target.region, row)) throw new PageActionError("stale_snapshot", "This row changed since that snapshot.");
		page.uses(region.el);
		await page.acts(() => running.race(() => handler({rowKey: row.key, signal: running.controller.signal, ...(args.value !== undefined ? {value: args.value} : {})})));
		return {};
	}
}

/**
 * Connects the page to the AutoTalk chat in its iframe. The agent finds what the page shows by itself, except what is marked
 * `data-agent-redact`. What is registered on the answer comes with your own words, rules and handlers. With
 * `automatic: false` there is nothing else.
 */
export function createPageAgent(options: PageAgentOptions): PageAgent {
	const agent = new Agent(options);
	if (options.autoStart !== false) agent.start();
	return agent;
}
