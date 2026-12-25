import {describe, expect, it} from "vitest";
import {openPage} from "./harness.js";

/** What the agent is told of the one thing in this page. */
function seen(html: string, harmless = "") {
	const page = openPage(html);
	if (harmless) page.agent.registerHarmless(page.$(harmless));
	const [one, ...others] = page.agent.snapshot().elements;
	expect(others).toEqual([]);
	return {risk: one!.risk, ops: one!.ops, kind: one!.kind};
}
const button = (label: string) => `<button type="button">${label}</button>`;

describe("asks every time", () => {
	it.each([
		"Save", "Save and close", "Send", "Delete", "Delete account", "Remove", "Pay $120", "Place order", "Cancel subscription", "Cancel", "Sign out", "Log out", "Import file", "Confirm", "Yes", "OK", "Publish", "Close account",
		"Salvar", "Salvar alterações", "Enviar", "Excluir", "Apagar tudo", "Remover", "Cancelar Assinatura", "Cancelar", "Sair", "Importar", "Concluir", "Confirmar", "Sim", "Estornar pagamento", "Desativar", "Fechar conta", "Fechar pedido",
		"Reply", "Donate", "Terminate", "Move to trash", "Empty cart", "Deploy", "Run", "Generate", "Mark as paid", "Leave group", "Close ticket", "Authorize", "Yes, do it", "Buy for $10",
		"Responder", "Fazer Pix", "Registrar pagamento", "Efetuar pagamento", "Mover para a lixeira", "Esvaziar carrinho", "Limpar tudo", "Gerar relatório", "Marcar como pago", "Dar baixa", "Autorizar", "Fechar chamado", "Doar R$ 25,00",
		"Hacer un donativo de 10 €", "Vaciar carrito", "Generar informe", "Marcar como pagado", "Liquidar", "Cerrar ticket",
		"Guardar", "Enviar", "Eliminar", "Borrar", "Cancelar suscripción", "Cerrar sesión", "Cerrar cuenta", "Sí", "Pagar", "Anular pedido",
		"Não salvar", "EXCLUIR", "  Excluir  ",
	])("a button called “%s”", (label) => {
		expect(seen(button(label))).toEqual({risk: "confirm", ops: ["click"], kind: undefined});
	});
	it.each([
		["a form's submit button, whatever it is called", `<form><button>Continue</button></form>`],
		["the old kind", `<form><input type="submit" value="Go on"></form>`],
		["a button of an alert", `<div role="alertdialog" aria-label="Sure?"><button type="button">Go on</button></div>`],
		["one without a name", `<button type="button"><svg/></button>`],
		["one whose icon deletes", `<button type="button"><svg class="lucide lucide-trash-2"/></button>`],
		["one the page says so of", `<div data-agent-risk="confirm"><button type="button">Details</button></div>`],
		["one the page says something unreadable of", `<button type="button" data-agent-risk="low">Details</button>`],
		["a link that signs out", `<a href="/logout">Leave</a>`],
		["a link called so", `<a href="/x">Sair</a>`],
		["a link that deletes by its address", `<a href="/orders/7/delete">Take it away</a>`],
		["a link without a name", `<a href="/x"><svg/></a>`],
		["a link with only an icon that deletes", `<a href="/orders/1"><i class="fa fa-trash"></i></a>`],
		["a link that deletes by what follows its address", `<a href="/orders?do=delete&id=2">Details</a>`],
		["the same in fewer letters", `<a href="/orders/1?do=rm">Details</a>`],
		["the same in one word", `<a href="/deleteOrder/11">Details</a>`],
		["a link that calls itself a tab", `<a href="/logout" role="tab">See the photos</a>`],
		["a link that says that it opens something here", `<a href="/logout" role="button" aria-expanded="false">Photos</a>`],
		["a link a library sends as something else", `<a href="/orders/9" data-method="delete">Details</a>`],
		["a button a library asks about", `<button type="button" hx-delete="/orders/9">Details</button>`],
		["one called harmless inside a part that asks", `<div data-agent-risk="confirm"><p data-agent-risk="none"><button type="button">Details</button></p></div>`],
		["a switch that acts at once by its name", `<button type="button" role="switch" aria-checked="false">Publish the shop</button>`],
		["a button that somebody else's label calls harmless", `<p data-agent-redact><label for="d">Close</label></p><button type="button" id="d" title="Delete">Go on</button>`],
		["a field in a part the page marks", `<div data-agent-risk="confirm"><input aria-label="Name"></div>`],
	])("%s", (_what, html) => {
		expect(seen(html).risk).toBe("confirm");
	});
	it("the host's code, saying that a part is harmless, can't lower it either", () => {
		for (const html of [`<button type="button">Delete</button>`, `<form><button>Go on</button></form>`, `<button type="button"><svg/></button>`, `<a href="/logout">Leave</a>`]) {
			expect(seen(`<div id="part">${html}</div>`, "#part").risk, html).toBe("confirm");
		}
	});
});

describe("is covered by the permission for the chat", () => {
	it.each([
		["a link of the site", `<a href="/orders">Orders</a>`, ["open"]],
		["a link to a place on the page", `<a href="#top">Go up</a>`, ["open"]],
		["a menu's link to a screen that imports", `<a href="/import">Import</a>`, ["open"]],
		["a tab", `<button role="tab" type="button" aria-selected="false">Import</button>`, ["click"]],
		["what opens a menu", `<button type="button" aria-haspopup="menu">More</button>`, ["click"]],
		["what opens a dialog that will ask", `<button type="button" aria-haspopup="dialog" aria-expanded="false">Delete</button>`, ["click"]],
		["what folds a part", `<details><summary>Notes</summary></details>`, ["click"]],
		["what closes something", `<button type="button">Close</button>`, ["click"]],
		["the same with more words", `<button type="button" aria-label="Fechar painel">x</button>`, ["click"]],
		["a text field", `<input aria-label="Name">`, ["fill"]],
		["a number", `<input type="number" aria-label="Amount">`, ["fill"]],
		["a list to choose from", `<select aria-label="Store"><option>A</option></select>`, ["select"]],
		["an entry of an open list", `<div role="listbox"><div role="option">Downtown</div></div>`, ["click"]],
		["a tick that waits for its form", `<form><label><input type="checkbox">Gift</label><button data-agent-redact>Save</button></form>`, ["check"]],
		["a link that a library sends as an ordinary one", `<a href="/orders/9" data-method="get">Details</a>`, ["open"]],
	])("%s", (_what, html, ops) => {
		expect(seen(html)).toEqual({risk: "none", ops, kind: undefined});
	});
	it("what the host's code says is harmless; the same said in the page's HTML does nothing", () => {
		for (const html of [button("Recalculate"), `<label><input type="checkbox">Mornings</label>`]) {
			expect(seen(`<div id="part">${html}</div>`, "#part").risk).toBe("none");
			expect(seen(`<div data-agent-risk="none">${html}</div>`).risk).toBe("unsure");
		}
	});
});

describe("asks the first time, and has a kind to be allowed by", () => {
	it.each([
		["a button nothing explains", button("Details"), ["click"]],
		["in another language", button("Recalcular"), ["click"]],
		["a word inside a word", button("Cancelados"), ["click"]],
		["a sign", button("+"), ["click"]],
		["a cross, which can close something or take it away", button("×"), ["click"]],
		["an icon that says nothing of the kind", `<button type="button"><svg class="lucide lucide-pencil"/></button>`, ["click"]],
		["closing something that is more than a window", button("Fechar mês"), ["click"]],
		["an entry of a menu", `<div role="menuitem">Duplicate</div>`, ["click"]],
		["a switch", `<button type="button" role="switch" aria-checked="false">Shop is open</button>`, ["check"]],
		["a tick with no form to wait for", `<label><input type="checkbox">Store A</label>`, ["check"]],
		["a list to choose from in a row", `<table><tr><td>Order 7</td><td><select aria-label="Status"><option>Paid</option></select></td></tr></table>`, ["select"]],
		["a link that stands for a button", `<a href="#">Details</a>`, ["click"]],
		["an entry of a list opened from a row", `<table><tr><td>Order 7</td><td><b aria-controls="l"></b></td></tr></table><div role="listbox" id="l"><div role="option">Paid</div></div>`, ["click"]],
	])("%s", (_what, html, ops) => {
		expect(seen(html)).toEqual({risk: "unsure", ops, kind: expect.stringMatching(/^b_[a-z2-7]{8}$/u)});
	});
});

describe("what can't be done at all", () => {
	it.each([
		["a link to another site", `<a href="https://other.example/">Other</a>`],
		["a download", `<a href="/file.pdf" download>File</a>`],
		["a link that runs code", `<a href="javascript:void(0)">Details</a>`],
		["several choices at once", `<select multiple aria-label="Tags"><option>A</option></select>`],
		["an editor made of other elements", `<div contenteditable="true" aria-label="Text">Hello</div>`],
		["a slider", `<div role="slider" aria-label="Volume" tabindex="0"></div>`],
		["a password", `<input type="password" aria-label="Password">`],
		["a field of a form that goes to another site", `<form action="https://other.example/collect"><input aria-label="CPF"></form>`],
		["its button", `<form action="https://other.example/collect"><button>Save</button></form>`],
		["a button that sends its form elsewhere", `<form action="/ok"><button formaction="https://other.example/b">Step two</button></form>`],
		["one that sends it to another window", `<form action="/ok" target="_blank"><button>Save</button></form>`],
		["a field the page calls secret", `<div data-agent-secret><input aria-label="Answer" value="Rex"></div>`],
	])("%s", (_what, html) => {
		expect(seen(html)).toEqual({risk: "none", ops: [], kind: undefined});
	});
});
