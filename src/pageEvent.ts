/** `pageEvent`, a message of the older page bridge: same rules as the chat's `sanitizePageEvent`. */
import {cleanPageString, PAGE_EVENT_PATTERN, utf8Bytes} from "./protocol.js";

export type PageEventData = Record<string, string | number | boolean | null | string[]>;

const DATA_KEY_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]{0,31}$/;
const MAX_KEYS = 20;
const MAX_ITEMS = 20;
const MAX_BYTES = 2048;

export function pageEventMessage(name: string, data?: PageEventData): {type: "pageEvent"; v: 1; name: string; data?: PageEventData} | null {
	if (typeof name !== "string" || !PAGE_EVENT_PATTERN.test(name)) return null;
	const kept: PageEventData = {};
	for (const [key, value] of Object.entries(data ?? {}).filter(([entry]) => DATA_KEY_PATTERN.test(entry)).slice(0, MAX_KEYS)) {
		if (typeof value === "string") kept[key] = cleanPageString(value, 200) ?? "";
		else if (Array.isArray(value)) kept[key] = value.filter((item) => typeof item === "string").slice(0, MAX_ITEMS).map((item) => cleanPageString(item, 64) ?? "");
		else if (value === null || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) kept[key] = value;
	}
	const usable = Object.keys(kept).length > 0 && utf8Bytes(kept) <= MAX_BYTES;
	return {type: "pageEvent", v: 1, name, ...(usable ? {data: kept} : {})};
}
