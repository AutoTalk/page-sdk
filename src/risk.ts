/**
 * What pressing something nobody declared may do, by what the page says of it. In doubt it asks: `unsure` is the answer for
 * everything that is not clearly one thing or the other. The words only ever raise a risk, and everything that anything says
 * of it counts, not only the name it is shown by: other people's HTML on the page can give it another one.
 */
import {isFieldRole, isOpenedFromRow, isRealLink, isSubmitLike, isTag, leavesPage, sendsElsewhere} from "./dom.js";
import type {Found} from "./automatic.js";
import {attr, docOf, fieldsOf, has, nearest, tagOf, upFrom} from "./nodes.js";
import type {PageElementOp, PageRisk} from "./protocol.js";
import {plainWords} from "./secretText.js";

/** Words, and what is written here with a dash: a few words in a row. */
const listed = (words: string): ReadonlySet<string> => new Set(words.trim().split(/\s+/u).map((entry) => entry.replace(/-/gu, " ")));
const LONGEST = 3;
/** Saves, sends, deletes, pays, publishes, ends or gives away something. Portuguese, English and Spanish, as people write on buttons. */
const ACTS = listed(`
	bid place-bid dar-lance pujar
	save submit send resend reply forward notify delete remove erase destroy discard trash purge wipe empty clear-all delete-all cancel pay buy purchase checkout donate book-now place-order order-now make-payment
	subscribe unsubscribe upgrade downgrade renew activate deactivate disable suspend terminate confirm approve authorize authorise grant give-access reject accept decline publish unpublish post share invite
	import generate register transfer withdraw refund charge archive restore reset revoke block unblock ban kick finish finalize complete sign merge overwrite replace disconnect leave logout signout log-out
	sign-out sign-off end-session end-call close-account close-ticket close-case close-order close-invoice mark-as deploy execute run launch release trigger void reserve
	salvar salve gravar enviar envie mandar responder encaminhar reenviar notificar disparar submeter protocolar excluir exclua apagar apague deletar delete remover remova eliminar descartar esvaziar zerar
	lixeira limpar-tudo cancelar cancele pagar pague pix comprar compre doar quitar liquidar lancar dar-baixa efetuar efetivar contratar renovar reservar finalizar concluir assinar assine ativar desativar suspender
	rescindir confirmar confirme aprovar aprove autorizar rejeitar reprovar recusar aceitar aceite publicar publique postar compartilhar convidar importar importe gerar registrar cadastrar transferir sacar
	estornar reembolsar cobrar arquivar restaurar redefinir revogar bloquear desbloquear desconectar liberar executar rodar sair encerrar emitir substituir dar-acesso marcar-como fechar-conta encerrar-conta
	fechar-chamado fechar-caso fechar-fatura fazer-pedido fechar-pedido
	guardar guarde grabar envia borrar borre suprimir anular donar abonar vaciar papelera limpiar-todo efectuar suscribir suscribirse suscribirme activar desactivar aprobar rechazar aceptar compartir invitar
	generar retirar archivar restablecer revocar ejecutar salir cerrar-sesion cerrar-cuenta cerrar-ticket cerrar-caso cerrar-factura hacer-pedido dar-acceso reemplazar
`);
/** What takes money: then the sum beside it is part of what somebody says yes to. */
const PAYS = listed(`
	pay buy purchase checkout donate bid place-bid dar-lance pujar order-now place-order make-payment subscribe upgrade renew charge transfer withdraw refund
	pagar pague pix comprar compre doar quitar liquidar contratar renovar fazer-pedido finalizar-compra finalizar-pedido assinar transferir sacar estornar reembolsar cobrar
	donar abonar hacer-pedido suscribir suscribirse suscribirme retirar
`);
export function isPaying({said, label}: Pick<Found, "said" | "label">): boolean {
	return holds(plainWords(said), PAYS) || MONEY.test(label);
}

/** "Update" saves. "Atualizar" also draws a list anew, and only with what it is about does it say which. */
const UPDATES = /^(?:update(?! (?:list|page|view|results|chart|table|feed|preview)(?: |$))|(?:atualizar|atualize|actualizar|actualiza) (?!(?:(?:o|a|os|as|el|la|los|las) )?(?:lista|pagina|tela|painel|resultados|grafico|tabela|pantalla|tabla|panel|vista|agora|ahora)(?: |$))\S)/u;
/** Of a link, which only opens something: what a site does behind one all the same. */
const LINK_ACTS = listed(`
	delete remove erase destroy purge trash cancel unsubscribe revoke logout signout log-out sign-out excluir apagar deletar remover lixeira cancelar revogar desconectar sair eliminar borrar quitar anular papelera
	revocar salir cerrar-sesion desconectarse disconnect deactivate terminate desativar desactivar
`);
/** The same in its address, where they are shorter, and an action stands that a page for it would not. */
const ADDRESS_ACTS: ReadonlySet<string> = new Set([...LINK_ACTS, ...listed("rm del kill void refund approve reject accept decline confirm aprovar rejeitar aceitar confirmar aprobar rechazar aceptar")]);
/** What libraries read an action of a link or a button from. */
const ACTING_ATTRIBUTES = ["data-method", "data-turbo-method", "hx-post", "hx-put", "hx-patch", "hx-delete", "data-confirm", "data-turbo-confirm", "hx-confirm"];
/** How an answer begins to a question the page asked: "Yes", "Sim, pode". */
const ANSWERS = /^(?:yes|ok|okay|sim|si|agree|concordo|acepto|aceito)(?: |$)/u;
/** What closing something is called, and what may stand beside it: "Close the account" is another thing. */
const CLOSES = /^(?:close|dismiss|back|go back|fechar|voltar|cerrar|volver|atras)(?: (?:the|this|o|a|os|as|esta|este|el|la|dialog|dialogue|modal|menu|panel|window|sidebar|popup|notice|message|details|dialogo|janela|painel|aviso|mensagem|detalhes|ventana|mensaje|detalles))*$/u;
/** How icon sets call what deletes, sends or saves. */
const ICON_ACTS = /(?:^|-)(?:trash|delete|remove|bin|garbage|send|paper-plane|save|floppy|disk|check|power|log-out|logout|sign-out|exit|ban|archive|credit-card|upload|cloud-upload)(?:-|$)/u;
/** The words of icons that only show, open or move something. Any other icon alone, "user-minus", says nothing sure. */
const ICON_SHOWS = listed(`
	chevron chevrons arrow arrows caret angle angles back menu bars hamburger search magnifying glass eye info information question help more ellipsis dots three kebab meatballs
	filter funnel sort ascending descending expand collapse maximize minimize zoom calendar days settings gear cog sliders copy pencil pen edit bell user list home house
`);
/** How they are drawn, and where they point: a circle alone can be a tick that saves at once. */
const ICON_DRAWN = listed(`up down left right in out less asc desc double single horizontal vertical vert mark circle square round rounded outline outlined solid regular icon alt line fill filled small large h v ios keyboard`);
/** Closes what it stands in, but in a row it takes that away. */
const ICON_CLOSES = listed("x xmark close cross times");
function onlyShowsIcon(name: string, inRecord: boolean): boolean {
	const words = name.split(/[^a-z]+/u).filter(Boolean);
	const telling = words.filter((word) => !ICON_DRAWN.has(word));
	if (telling.length === 0) return false;
	return telling.every((word) => ICON_SHOWS.has(word)) || (!inRecord && telling.every((word) => ICON_CLOSES.has(word)));
}
/** A sum on a button is what it takes: "Donate $10", "R$ 25,00". */
const MONEY = /[$€£¥₹]\s?\d|\d[\d.,]*\s?(?:€|£|₹|(?:reais|euros?|dollars?|usd|eur|brl)\b)/iu;

function holds(words: string, list: ReadonlySet<string>): boolean {
	const each = words.split(" ");
	return each.some((word, i) => {
		let some = word;
		for (let more = 1; !list.has(some); more += 1) {
			if (more === LONGEST || i + more >= each.length) return false;
			some += ` ${each[i + more]}`;
		}
		return true;
	});
}

/** On it, or anywhere around it. Its other value only does something where the host's code gives it: HTML can come from anyone. */
export function isMarkedToAsk(el: Element): boolean {
	for (const node of upFrom(el)) if ((attr(node, "data-agent-risk") ?? "none") !== "none") return true;
	return false;
}

/** Where a link leads, as words: `/deleteOrder/11?do=rm` too. */
function addressWords(link: Element): string {
	const {pathname, search, hash} = link as HTMLAnchorElement;
	return plainWords(`${pathname} ${search} ${hash}`);
}
export function isActingLink({el, label, icon, said}: Pick<Found, "el" | "label" | "icon" | "said">): boolean {
	return !label || (icon && ICON_ACTS.test(label)) || holds(plainWords(said), LINK_ACTS) || holds(addressWords(el), ADDRESS_ACTS) || acts(el);
}
/** "Refund $120" is no way to a page about refunds. */
function isPayingLink({label}: Pick<Found, "label">): boolean {
	return MONEY.test(label) && holds(plainWords(label).split(" ")[0]!, PAYS);
}
function isOnThisScreen(link: Element): boolean {
	const {pathname, search} = docOf(link).location;
	const {pathname: path, search: query, hash} = link as HTMLAnchorElement;
	return path === pathname && query === search && hash !== "" && !/^#!?\/./u.test(hash);
}
function acts(el: Element): boolean {
	return ACTING_ATTRIBUTES.some((name) => has(el, name) && attr(el, name)?.toLowerCase() !== "get");
}

/** Whether pressing it opens or closes something on the page, or only shows another part of it. */
function onlyShows(el: Element): boolean {
	const popup = attr(el, "aria-haspopup");
	return attr(el, "role") === "tab" || tagOf(el) === "summary" || has(el, "aria-expanded") || (popup !== null && popup !== "false");
}

/** Whether a tick waits for the form around it to be sent. */
function waitsForForm(el: Element): boolean {
	const form = (el as Partial<HTMLInputElement>).form ?? nearest(el, "form");
	return form !== null && form !== undefined && fieldsOf(form).some(isSubmitLike);
}

/** `harmless`: the host's code says that nothing in there changes anything by itself. */
export function riskOf(one: Pick<Found, "el" | "of" | "role" | "label" | "icon" | "said" | "record" | "area">, harmless = false): PageRisk {
	const {el, of, role, label, icon, said, record, area} = one;
	if (isMarkedToAsk(el) || isMarkedToAsk(of)) return "confirm";
	const words = plainWords(said);
	// A link is one whatever role it gives itself.
	// One that leads to a place on this very screen opens nothing: what it is called says what it does.
	if (isRealLink(el)) return isActingLink(one) || isPayingLink(one) || (isOnThisScreen(el) && (holds(words, ACTS) || MONEY.test(said))) ? "confirm" : "none";
	if (!isFieldRole(role)) {
		if (isSubmitLike(el) || isSubmitLike(of)) return "confirm";
		if (onlyShows(el)) return "none";
		if (attr(el, "role") === "option") return isOpenedFromRow(el) ? "unsure" : "none";
		// The words in a whole card or row that can be pressed are what it shows, a sum too, and not what it does.
		if (!label || acts(el) || nearest(el, "[role=\"alertdialog\"]") || ANSWERS.test(plainWords(label)) || UPDATES.test(plainWords(label)) || holds(words, ACTS) || (icon && ICON_ACTS.test(label)) || (!area && MONEY.test(said))) return "confirm";
		if (harmless || (!icon && CLOSES.test(plainWords(label)))) return "none";
		return icon && !onlyShowsIcon(label, Boolean(record)) ? "confirm" : "unsure";
	}
	if (role === "textbox" || role === "spinbutton") return "none";
	// One opened from a list says so; one in a row usually saves as soon as something is chosen.
	if (role === "combobox") return record && !harmless ? "unsure" : "none";
	if (waitsForForm(of)) return "none";
	return holds(words, ACTS) ? "confirm" : harmless ? "none" : "unsure";
}

/** What can be done with it, by how it takes it. */
export function opsOf({el, of, role, secret}: Pick<Found, "el" | "of" | "role" | "secret">): PageElementOp[] {
	// What leaves the site, a form as well as a link, is for the person to do.
	if (secret || leavesPage(el) || sendsElsewhere(of)) return [];
	if (isRealLink(el)) return ["open"];
	if (isTag(of, "input") || isTag(of, "textarea")) {
		if (role === "checkbox" || role === "radio") return ["check"];
		return role === "button" ? ["click"] : ["fill"];
	}
	if (isTag(of, "select")) return of.multiple ? [] : ["select"];
	switch (role) {
		case "checkbox": case "radio": case "switch": return ["check"];
		// An editor made of other elements, or a slider: only its own code knows how to change it.
		case "textbox": case "spinbutton": return [];
		default: return ["click"];
	}
}
