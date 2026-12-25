import {boxOf, nearest, viewOf} from "./nodes.js";

/** A press as a person's hand makes it. Many components answer the pointer or the mouse going down, and never hear a bare click. */
export function press(el: Element, keepFocus: boolean): void {
	const view = viewOf(el);
	if (!view) return;
	const box = boxOf(el);
	const at = {
		bubbles: true, cancelable: true, composed: true, button: 0, detail: 1,
		clientX: box.left + box.width / 2, clientY: box.top + box.height / 2,
	};
	const Pointer = typeof view.PointerEvent === "function" ? view.PointerEvent : view.MouseEvent;
	const pointer = (type: string, buttons: number) => el.dispatchEvent(new Pointer(type, {...at, buttons, pointerId: 1, pointerType: "mouse", isPrimary: true} as PointerEventInit));
	const mouse = (type: string, buttons: number) => el.dispatchEvent(new view.MouseEvent(type, {...at, buttons}));
	pointer("pointerover", 0);
	mouse("mouseover", 0);
	pointer("pointermove", 0);
	mouse("mousemove", 0);
	const mouseFollows = pointer("pointerdown", 1);
	const focusFollows = !mouseFollows || mouse("mousedown", 1);
	// What the browser does itself for a real one. Not while the person is writing in the chat: their next key would go to the page.
	if (focusFollows && !keepFocus) (nearest(el, "a[href], button, input, select, textarea, summary, [tabindex], [contenteditable]") as HTMLElement | null)?.focus({preventScroll: true});
	pointer("pointerup", 0);
	if (mouseFollows) mouse("mouseup", 0);
	(el as HTMLElement).click();
}
