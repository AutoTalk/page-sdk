/** Which browser tab this is. Kept in `sessionStorage`, which a duplicated tab copies: the copy must notice and rename itself. */
import {PAGE_TOKEN_PATTERN} from "./protocol.js";

const STORAGE_KEY = "autotalk-page-tab";
const CHANNEL_NAME = "autotalk-page-tab";
/** How long another tab gets to say the id is its own. */
const CLAIM_WAIT_MS = 100;

const ID_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** 22 characters, 132 random bits. (`crypto.randomUUID` is missing on plain http pages.) */
export function randomToken(): string {
	return Array.from(crypto.getRandomValues(new Uint8Array(22)), (byte) => ID_ALPHABET[byte & 63]).join("");
}

/** This document. Two agents on one page share the tab, so they must not take each other for a duplicate. */
const thisDocument = randomToken();

export interface TabIdentity {
	readonly id: string;
	/** Resolves once no other tab claimed the id. */
	readonly ready: Promise<void>;
	stop(): void;
}

function readStored(): string | null {
	try {
		const stored = sessionStorage.getItem(STORAGE_KEY);
		return stored && PAGE_TOKEN_PATTERN.test(stored) ? stored : null;
	} catch {
		return null;
	}
}
function store(id: string): void {
	try {
		sessionStorage.setItem(STORAGE_KEY, id);
	} catch {
		// Storage is blocked: the id lives as long as the page.
	}
}

const SALT_KEY = "autotalk-page-salt";
let unstoredSalt: string | null = null;

/** Random and of this tab alone, for {@link addressToken}: kept over a reload, never sent to anyone. */
export function tabSalt(): string {
	try {
		const stored = sessionStorage.getItem(SALT_KEY);
		if (stored && PAGE_TOKEN_PATTERN.test(stored)) return stored;
		const salt = randomToken();
		sessionStorage.setItem(SALT_KEY, salt);
		return salt;
	} catch {
		return unstoredSalt ??= randomToken();
	}
}

export function openTabIdentity(onChange: (id: string) => void, documentId: string = thisDocument): TabIdentity {
	let id = readStored() ?? randomToken();
	store(id);
	if (typeof BroadcastChannel === "undefined") return {get id() { return id; }, ready: Promise.resolve(), stop() {}};

	const channel = new BroadcastChannel(CHANNEL_NAME);
	const ask = () => channel.postMessage({kind: "hello", id, from: documentId});
	channel.onmessage = ({data}: MessageEvent) => {
		if (!data || typeof data !== "object" || data.id !== id || data.from === documentId) return;
		if (data.kind === "hello") {
			channel.postMessage({kind: "taken", id, from: documentId, to: data.from});
		} else if (data.kind === "taken" && data.to === documentId) {
			id = randomToken();
			store(id);
			onChange(id);
		}
	};
	// A page back from the back/forward cache could not answer while it was frozen.
	const onShow = (event: PageTransitionEvent) => {
		if (event.persisted) ask();
	};
	window.addEventListener("pageshow", onShow);
	ask();
	let timer: ReturnType<typeof setTimeout>;
	const ready = new Promise<void>((resolve) => {
		timer = setTimeout(resolve, CLAIM_WAIT_MS);
	});
	return {
		get id() { return id; },
		ready,
		stop() {
			clearTimeout(timer);
			window.removeEventListener("pageshow", onShow);
			channel.close();
		},
	};
}
