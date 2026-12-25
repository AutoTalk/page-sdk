// @vitest-environment node
// @ts-expect-error -- the package has no types of Node, and this test runs in it
import {Buffer as NodeBuffer} from "node:buffer";

interface Bytes extends Uint8Array {toString(encoding?: string): string}
const Buffer = NodeBuffer as {from(values: number[]): Bytes};
import {describe, expect, it} from "vitest";
import {HIDDEN, hideSecrets, isSecretName} from "../src/secretText.js";

/** Made here, never a real one; in pieces, so that no scanner takes this file for a leak. */
const made = (prefix: string, rest: string) => `${prefix}${rest}`;
const RUN = "q8Zr2Lk9Wd4Xv7Nb1Tc6Yh3Mf5Pj0Gs";

describe("the names of fields nobody may read", () => {
	it.each(["CVV", "cvc2", "Security code", "cardNumber", "card_number", "cc-number", "Número do cartão", "Código de segurança *", "Código de seguridad", "Número de la tarjeta", "OTP", "One-time code", "Verification code", "API key", "apiKey", "Client secret", "Chave de API", "Clave secreta", "Password", "Senha", "Nova senha", "Contraseña", "passphrase"])("%s", (name) => {
		expect(isSecretName(name)).toBe(true);
		expect(isSecretName("", name)).toBe(true);
	});
	// An invoice's "chave de acesso" is printed on it, and a "PIN code" is a place in some countries.
	it.each(["Discount code", "Code", "Card holder", "Name on card", "Order number", "Chave de acesso", "Key", "Secret Santa", "Postal code", "PIN code", "Código do procedimento", "Token name", "Notes"])("not %s", (name) => {
		expect(isSecretName(name)).toBe(false);
	});
});

it("a key is one with characters in it that nobody sees", () => {
	for (const unseen of ["\u200b", "\u00ad", "\u2060"]) expect(hideSecrets(`Copy ${made("sk_live_", RUN).replace(/(.{8})/gu, `$1${unseen}`)} now`)).toBe(`Copy ${HIDDEN} now`);
});

describe("keys", () => {
	it.each([
		["a payment key", made("sk_live_", RUN)],
		["a model provider's key", made("sk-", `proj-${RUN}`)],
		["a code host's key", made("ghp_", RUN)],
		["a chat app's key", made("xoxb-", "123456789012-abcdefABCDEF")],
		["a cloud key", made("AKIA", "Q8ZR2LK9WD4XV7NB")],
		["a signed session", `${made("eyJ", "hbGciOiJIUzI1NiJ9")}.${made("eyJ", "zdWIiOiIxMjM0NTY3ODkwIn0")}.dozjgNryP4J3jVmNHl0w5N`],
		["somebody's own key", made("acme_", RUN)],
		["a long run without a name", `${RUN}${RUN}`],
		["32 hexadecimal digits", "9f86d081884c7d659a2feaa0c55ad015"],
		["a private key", "-----BEGIN PRIVATE KEY-----\nMIIEvQ\n-----END PRIVATE KEY-----"],
	])("%s is hidden, and the words around it stay", (_name, key) => {
		expect(hideSecrets(`Copy it now: ${key} and keep it.`)).toBe(`Copy it now: ${HIDDEN} and keep it.`);
	});

	it("random keys of every common alphabet are hidden, but for one in three hundred at most", () => {
		// The same ones each time.
		let seed = 20261222;
		const byte = () => {
			seed = (seed + 0x6d2b79f5) | 0;
			let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
			mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
			return ((mixed ^ (mixed >>> 14)) >>> 0) & 255;
		};
		const base36 = (bytes: Bytes) => Array.from(bytes, (value) => (value % 36).toString(36)).join("");
		const missed: string[] = [];
		for (let i = 0; i < 3000; i += 1) {
			const bytes = Buffer.from(Array.from({length: 32}, byte));
			for (const key of [bytes.toString("base64url"), bytes.toString("base64"), bytes.toString("hex"), base36(bytes), made("acme_", bytes.toString("base64url")), made("acme_", bytes.toString("hex"))]) {
				if (!hideSecrets(`x ${key} y`).includes(HIDDEN)) missed.push(key);
			}
		}
		expect(missed.length, missed.slice(0, 5).join(" ")).toBeLessThanOrEqual(60);
	});

	it("inside an address only the key goes", () => {
		expect(hideSecrets(`https://app.example.com/invite/${RUN}${RUN}?from=mail`)).toBe(`https://app.example.com/invite/${HIDDEN}?from=mail`);
	});
});

describe("card numbers", () => {
	it.each(["4111111111111111", "4111 1111 1111 1111", "4111-1111-1111-1111", "5555 5555 5555 4444", "3782 822463 10005", "6362970000457013"])("%s is hidden", (card) => {
		expect(hideSecrets(`Card ${card}, valid`)).toBe(`Card ${HIDDEN}, valid`);
	});
	it.each(["4111 1111 1111 1112", "1234 5678 9012 3456"])("%s is not one", (number) => {
		expect(hideSecrets(`No. ${number}`)).toBe(`No. ${number}`);
	});
});

describe("what a page is full of stays", () => {
	it.each([
		"relatorio_producao_2026_12_unimed_central.xlsx",
		"backup-2026-12-22-10-45-33-final-version.zip",
		"producao_medica_dezembro_2026_convenio_saude_paginas_1_a_20.pdf",
		"https://admin.example.com/orders/2026/december/downtown-store?status=paid&page=2",
		"order 550e8400-e29b-41d4-a716-446655440000 of 12 November",
		"6b1fed41a41d637451be732f",
		"pi_3NxY2KLkdIwHu7ix0QwErTyU of cus_NffrFeUfNV2Hib",
		"3526 1212 3456 7800 0195 5500 1000 0012 3410 0001 2345",
		"35261212345678000195550010000012341000012345",
		"23793.38128 60007.827136 95000.063305 9 84660000012345",
		"CPF 123.456.789-09, CNPJ 12.345.678/0001-95, +55 11 91234-5678",
		"Colecistectomia videolaparoscopica com colangiografia intraoperatoria",
		"R$ 1.234.567,89 em 31 procedimentos",
		"pneumoultramicroscopicsilicovolcanoconiosis",
		"INTERNATIONALIZATION-AND-LOCALIZATION-2026",
		"RelatorioProducaoMedicaDezembro2026Consolidado.pdf",
		"2026-12-22T10:45:33.123Z",
		"gravacao_h264_1080p_60fps_canal2_parte3_final.mp4",
		"MLB1234567890-cafeteira-eletrica-127v-preta",
		"https://admin.example.com/customers/6b1fed41a41d637451be732f/orders/edit",
		"data-agent-redact aria-labelledby class=\"flex items-center gap-2\"",
	])("%s", (text) => {
		expect(hideSecrets(text)).toBe(text);
	});
});
