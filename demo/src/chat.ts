/** The chat's session and the older page bridge, as a host writes them itself. The SDK takes no part in either. */
import {useEffect, useRef, useState, type RefObject} from "react";

export interface Chat {
	src: string;
	origin: string;
}

async function readJson(url: string, init?: RequestInit): Promise<Record<string, unknown>> {
	const response = await fetch(url, init);
	if (!response.ok) throw new Error(`${url}: ${response.status}`);
	return await response.json() as Record<string, unknown>;
}

/** The chat's address from `/demo-config.json`; null while loading, "none" when no server gives one. */
export function useChat(): Chat | null | "none" {
	const [chat, setChat] = useState<Chat | null | "none">(null);
	useEffect(() => {
		let gone = false;
		readJson("/demo-config.json").then(({chatUrl}) => {
			const url = new URL(String(chatUrl));
			url.searchParams.set("parentOrigin", window.location.origin);
			url.searchParams.set("session", "parent");
			url.searchParams.set("header", "0");
			if (!gone) setChat({src: url.toString(), origin: url.origin});
		}).catch(() => {
			if (!gone) setChat("none");
		});
		return () => {
			gone = true;
		};
	}, []);
	return chat;
}

/** Hands the session over at `widgetReady` and renews it at `sessionExpired`; says where the person is (`pageContext`). */
export function useChatBridge(iframe: RefObject<HTMLIFrameElement | null>, origin: string | null, context: {route: string; title: string; dialog: string | null}): void {
	const ready = useRef(false);
	const latest = useRef(context);
	const {route, title, dialog} = context;
	useEffect(() => {
		latest.current = {route, title, dialog};
		if (ready.current && origin) iframe.current?.contentWindow?.postMessage({type: "pageContext", v: 1, context: latest.current}, origin);
	}, [iframe, origin, route, title, dialog]);
	useEffect(() => {
		if (!origin) return;
		const onMessage = (event: MessageEvent) => {
			const frame = iframe.current?.contentWindow;
			if (!frame || event.source !== frame || event.origin !== origin) return;
			const type = (event.data as {type?: unknown} | null)?.type;
			if (type !== "widgetReady" && type !== "sessionExpired") return;
			ready.current = true;
			void readJson("/demo-session", {method: "POST"}).then(({token}) => {
				frame.postMessage({type: "setSession", token}, origin);
				frame.postMessage({type: "pageContext", v: 1, context: latest.current}, origin);
			}).catch((error: unknown) => console.error("The demo could not open a chat session", error));
		};
		window.addEventListener("message", onMessage);
		return () => {
			ready.current = false;
			window.removeEventListener("message", onMessage);
		};
	}, [iframe, origin]);
}
