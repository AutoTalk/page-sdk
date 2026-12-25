import {all, bodyOf, rootElementOf} from "./nodes.js";

/** "The assistant is using this page · Stop", in a shadow root so the page's styles and this one's never meet. */
export interface PageAgentLabels {
	/** Read out when the bar appears. */
	active: string;
	stop: string;
	/** The bar's name for assistive technology. */
	bar: string;
}
export const DEFAULT_LABELS: PageAgentLabels = {
	active: "The assistant is using this page",
	stop: "Stop",
	bar: "Assistant control",
};

export interface ControlBar {
	show(): void;
	hide(): void;
	/** The bar's own element: a press on it is not the person taking over the page. */
	readonly element: Element | null;
}
export interface ControlBarContext {
	stop: () => void;
	labels: () => PageAgentLabels;
}

const STYLE = `
:host { all: initial; }
.bar {
	position: fixed; z-index: 2147483647; pointer-events: auto;
	left: 50%; bottom: calc(var(--agent-bar-bottom, 16px) + env(safe-area-inset-bottom, 0px)); transform: translateX(-50%);
	box-sizing: border-box; width: max-content; max-width: calc(100vw - 24px);
	display: flex; align-items: center; gap: 12px; padding: 6px 6px 6px 16px;
	font: 500 14px/1.35 system-ui, sans-serif;
	color: var(--agent-bar-color, #fff); background: var(--agent-bar-background, #1c1f26);
	border: 1px solid rgb(255 255 255 / .22); border-radius: 999px; box-shadow: 0 6px 24px rgb(0 0 0 / .3);
}
.said { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--agent-bar-accent, #5ad19a); }
button {
	flex: none; min-width: 64px; min-height: 44px; padding: 0 18px; cursor: pointer;
	font: inherit; font-weight: 600; color: #1c1f26; background: #fff; border: 0; border-radius: 999px;
}
button:hover { background: #e7e9ee; }
button:focus-visible { outline: 3px solid var(--agent-bar-accent, #5ad19a); outline-offset: 2px; }
@media (prefers-reduced-motion: no-preference) {
	.dot { animation: pulse 1.6s ease-in-out infinite; }
	@keyframes pulse { 50% { opacity: .35; } }
}
@media (forced-colors: active) { .bar, button { border: 1px solid ButtonText; } }
`;

export function createControlBar(doc: Document, {stop, labels}: ControlBarContext): ControlBar {
	let host: HTMLElement | null = null;
	let status: HTMLElement;
let text: HTMLElement;
	let button: HTMLButtonElement;
	let group: HTMLElement;
	let shown = false;
	let speak: ReturnType<typeof setTimeout> | undefined;

	const build = () => {
		host = doc.createElement("div");
		host.setAttribute("data-agent-control-bar", "");
		// Dialog libraries put aria-hidden on everything around a modal but live regions: Stop must stay within reach.
		host.setAttribute("aria-live", "off");
		const root = host.attachShadow({mode: "open"});
		const style = doc.createElement("style");
		style.textContent = STYLE;
		group = doc.createElement("div");
		group.className = "bar";
		group.setAttribute("role", "region");
		const dot = doc.createElement("span");
		dot.className = "dot";
		dot.setAttribute("aria-hidden", "true");
		text = doc.createElement("span");
		// Seen at once in the bar; said by a live region of its own, which speaks only what arrives after it is there.
		text.setAttribute("aria-hidden", "true");
		status = doc.createElement("span");
		status.className = "said";
		status.setAttribute("role", "status");
		button = doc.createElement("button");
		button.type = "button";
		button.addEventListener("click", stop);
		group.append(dot, text, status, button);
		root.append(style, group);
		return host;
	};

	/** A native modal makes everything outside it inert, Stop included: the bar moves into it, and back out after. */
	const place = () => {
		if (!shown || !host) return;
		const modal = all(doc, "dialog[open]").filter((el) => {
			try {
				return el.matches(":modal");
			} catch {
				return false;
			}
		}).at(-1);
		const parent = modal ?? bodyOf(doc);
		if (host.parentNode !== parent) parent.append(host);
	};
	const observer = new MutationObserver(place);

	return {
		get element() { return host; },
		show() {
			const words = labels();
			host ??= build();
			group.setAttribute("aria-label", words.bar);
			button.textContent = words.stop;
			text.textContent = words.active;
			if (shown) {
				status.textContent = words.active;
				return;
			}
			shown = true;
			place();
			observer.observe(rootElementOf(doc), {childList: true, subtree: true, attributes: true, attributeFilter: ["open"]});
			clearTimeout(speak);
			speak = setTimeout(() => {
				status.textContent = words.active;
			}, 50);
		},
		hide() {
			shown = false;
			clearTimeout(speak);
			observer.disconnect();
			if (host) {
				status.textContent = "";
				host.remove();
			}
		},
	};
}
