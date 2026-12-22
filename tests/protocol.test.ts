// @vitest-environment node
import {describe, expect, it} from "vitest";
import {
	cleanPageString, fitPageSnapshot, PAGE_HOST_ERRORS, pageControlMessage, pageRequestMessage, pageResultMessage, pageStopMessage, sanitizePageCapabilities,
	sanitizePageControl, sanitizePageRequest, sanitizePageResult, sanitizePageSnapshot, sanitizePageStop, shapePageSnapshot, utf8Bytes, type PageSnapshot,
} from "../src/protocol.js";
import vectors from "../vectors/protocol.json";

const validators: Record<string, (value: unknown) => unknown> = {
	pageCapabilities: sanitizePageCapabilities,
	pageRequest: sanitizePageRequest,
	pageResult: sanitizePageResult,
	pageControl: sanitizePageControl,
	pageStop: sanitizePageStop,
	snapshot: sanitizePageSnapshot,
};

describe("shared vectors", () => {
	it("cover every kind", () => {
		expect(new Set(vectors.map((vector) => vector.kind))).toEqual(new Set(Object.keys(validators)));
	});
	it.each(vectors.map((vector) => [vector.name, vector] as const))("%s", (_name, {kind, input, expected}) => {
		const cleaned = validators[kind]!(input);
		expect(cleaned).toStrictEqual(expected);
		// Cleaning twice changes nothing: the chat and the server clean what the page already cleaned.
		if (cleaned) expect(validators[kind]!(cleaned)).toStrictEqual(cleaned);
	});
});

describe("strings", () => {
	it("follow the page bridge: line breaks to spaces, unseen characters gone, trimmed, cut on a whole character", () => {
		expect(cleanPageString(" a\tb\r\nc ", 99)).toBe("a b  c");
		for (const code of [0x00, 0x1f, 0x7f, 0x9f, 0xad, 0x61c, 0x180e, 0x200b, 0x200f, 0x2028, 0x202e, 0x2060, 0x206f, 0xfeff, 0xfff9, 0xfffb]) {
			expect(cleanPageString(`a${String.fromCharCode(code)}b`, 9), code.toString(16)).toBe("ab");
		}
		for (const code of [0xe0000, 0xe0041, 0xe007f, 0xe0100, 0xe0fff]) expect(cleanPageString(`a${String.fromCodePoint(code)}b`, 9), code.toString(16)).toBe("ab");
		expect(cleanPageString("a😀", 2)).toBe("a");
		expect(cleanPageString(5, 9)).toBeNull();
	});
});

describe("images", () => {
	const send = (image: Blob) => pageResultMessage({requestId: "r", ok: true, image})?.image;
	it("take a PNG, JPEG or WebP of at most 2 MB", () => {
		for (const type of ["image/png", "image/jpeg", "image/webp"]) expect(send(new Blob(["x"], {type}))).toBeInstanceOf(Blob);
		expect(send(new Blob(["x"], {type: "image/svg+xml"}))).toBeUndefined();
		expect(send(new Blob([new Uint8Array(2 * 1024 * 1024)], {type: "image/png"}))).toBeInstanceOf(Blob);
		expect(send(new Blob([new Uint8Array(2 * 1024 * 1024 + 1)], {type: "image/png"}))).toBeUndefined();
		expect(send(new Blob([], {type: "image/png"}))).toBeUndefined();
	});
});

describe("builders", () => {
	it("make what the validators accept", () => {
		expect(pageControlMessage({active: true, minimize: true})).toEqual({type: "pageControl", v: 1, active: true, minimize: true});
		expect(sanitizePageStop(pageStopMessage())).toEqual({type: "pageStop", v: 1});
		expect(pageRequestMessage({requestId: "r", op: "look", deadlineAt: 1})).toBeNull();
		expect(PAGE_HOST_ERRORS).toHaveLength(12);
	});
	it("survive a value that has no JSON", () => {
		const loop: Record<string, unknown> = {};
		loop.self = loop;
		expect(pageResultMessage({requestId: "r", ok: true, value: loop})).toEqual({type: "pageResult", v: 1, requestId: "r", ok: true});
	});
});

describe("fitting a snapshot into 24 KB", () => {
	const big = (rows: number, elements = 5): PageSnapshot => shapePageSnapshot({
		snapshotId: "s_1", route: "/", elements: Array.from({length: elements}, (_, i) => ({id: `e-${i}`, role: "combobox", label: "é".repeat(100), ops: [], risk: "none", options: Array.from({length: 50}, () => ({value: "v", label: "é".repeat(20)}))})),
		messages: [{role: "alert", text: "kept"}],
		regions: ["a", "b"].map((id) => ({id, rows: Array.from({length: rows}, (_, i) => ({key: `${i}`, cells: Array(5).fill("x".repeat(200)), ops: []})), text: "t".repeat(3000)})),
	})!;
	it("leaves a small one alone", () => {
		const small = shapePageSnapshot({snapshotId: "s", route: "/"})!;
		expect(fitPageSnapshot(small)).toBe(small);
	});
	it("drops rows first, and says so", () => {
		const fitted = fitPageSnapshot(big(25, 1));
		expect(utf8Bytes(fitted)).toBeLessThanOrEqual(24 * 1024);
		expect(fitted.truncated).toBe(true);
		expect(fitted.elements[0]!.options).toHaveLength(50);
		expect(fitted.regions.map((region) => region.text?.length)).toEqual([3000, 3000]);
		const left = fitted.regions.map((region) => region.rows.length);
		expect(left[0]).toBeGreaterThan(0);
		expect(Math.abs(left[0]! - left[1]!)).toBeLessThanOrEqual(1);
	});
	it("then outlines, options and elements, keeping the messages", () => {
		const fitted = fitPageSnapshot(big(25, 150));
		expect(utf8Bytes(fitted)).toBeLessThanOrEqual(24 * 1024);
		expect(utf8Bytes(fitted)).toBeGreaterThan(20 * 1024);
		expect(fitted.regions.every((region) => !region.rows.length && region.text === undefined)).toBe(true);
		expect(fitted.elements.length).toBeGreaterThan(50);
		expect(fitted.messages).toHaveLength(1);
	});
});
