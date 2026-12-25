import {bodyOf, boxOf, parentOf, rootElementOf} from "./nodes.js";

/**
 * A frame around one thing on the page: what the agent points at when the page has no mark of its own, and what a question in the
 * chat is about. Drawn over the page in a shadow root, so neither's styles meet the other's; it takes no press.
 */
export interface OutlineBox {
	/** `title` and `text` are the agent's words, shown as text only. */
	show(el: Element, words?: {title?: string; text: string}): void;
	hide(): void;
	/** Its own element: nothing in it is the page's. */
	readonly element: Element | null;
}

const STYLE = `
:host { all: initial; }
.frame {
	position: fixed; z-index: 2147483646; pointer-events: none; box-sizing: border-box; border-radius: 8px;
	border: 3px solid var(--agent-outline-color, #2f6fed); box-shadow: 0 0 0 3px rgb(255 255 255 / .85), 0 0 0 6px rgb(0 0 0 / .18);
}
.words {
	position: fixed; z-index: 2147483646; pointer-events: none; box-sizing: border-box; width: max-content; max-width: min(300px, calc(100vw - 24px)); padding: 10px 14px;
	font: 400 14px/1.4 system-ui, sans-serif; color: var(--agent-bar-color, #fff); background: var(--agent-bar-background, #1c1f26);
	border: 1px solid rgb(255 255 255 / .22); border-radius: 10px; box-shadow: 0 6px 24px rgb(0 0 0 / .3); overflow-wrap: anywhere;
}
.words b { display: block; font-weight: 600; }
.words[hidden] { display: none; }
@media (prefers-reduced-motion: no-preference) {
	.frame { animation: appear .25s ease-out; }
	@keyframes appear { from { opacity: 0; transform: scale(1.06); } }
}
@media (forced-colors: active) { .frame, .words { border-color: Highlight; } }
`;

/** What is drawn of a thing: a box that only assistive technology sees stands for the label people press. */
function drawnOf(el: Element): Element {
	for (let node: Element | null = el, up = 0; node && up < 4; node = parentOf(node), up += 1) {
		const {width, height} = boxOf(node);
		if (width >= 8 && height >= 8) return node;
	}
	return el;
}

/** `isWanted`: the chat it is drawn for is still there. Nobody else could ask for it to go. */
export function createOutline(doc: Document, isWanted: () => boolean = () => true): OutlineBox {
	let host: HTMLElement | null = null;
	let frame: HTMLElement;
	let words: HTMLElement;
	let target: Element | null = null;
	let next = 0;

	const place = () => {
		if (!target?.isConnected || !isWanted()) {
			hide();
			return;
		}
		const {top, left, width, height, bottom} = drawnOf(target).getBoundingClientRect();
		Object.assign(frame.style, {top: `${top - 6}px`, left: `${left - 6}px`, width: `${width + 12}px`, height: `${height + 12}px`});
		if (!words.hidden) {
			const view = rootElementOf(doc);
			const {offsetHeight, offsetWidth} = words;
			const under = bottom + 14 + offsetHeight <= view.clientHeight || top < offsetHeight + 14;
			Object.assign(words.style, {top: `${under ? bottom + 14 : top - 14 - offsetHeight}px`, left: `${Math.max(12, Math.min(left, view.clientWidth - offsetWidth - 12))}px`});
		}
		// The page can move under it in ways no event tells of.
		next = requestAnimationFrame(place);
	};
	const hide = () => {
		cancelAnimationFrame(next);
		target = null;
		host?.remove();
	};
	return {
		show(el, said) {
			if (!host) {
				host = doc.createElement("autotalk-page-outline");
				host.setAttribute("aria-hidden", "true");
				const root = host.attachShadow({mode: "open"});
				const style = doc.createElement("style");
				style.textContent = STYLE;
				frame = doc.createElement("div");
				frame.className = "frame";
				words = doc.createElement("div");
				words.className = "words";
				root.append(style, frame, words);
			}
			cancelAnimationFrame(next);
			target = el;
			words.hidden = !said;
			words.replaceChildren();
			if (said?.title) {
				const title = doc.createElement("b");
				title.textContent = said.title;
				words.append(title);
			}
			if (said) words.append(said.text);
			bodyOf(doc).append(host);
			const {top, bottom} = drawnOf(el).getBoundingClientRect();
			if (top < 0 || bottom > rootElementOf(doc).clientHeight) drawnOf(el).scrollIntoView({block: "center", inline: "nearest"});
			place();
		},
		hide,
		get element() {
			return host?.isConnected ? host : null;
		},
	};
}
