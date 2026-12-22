# @autotalk/page-sdk

Your AutoTalk chat agent, embedded in your web app, can read the page your user is on, point at things, fill fields and press buttons. It reaches **only what your code declares**, and your own code runs every action. This package is that code: it runs in your page, has no dependencies, and loads nothing from AutoTalk.

It runs with your user's full rights. Read [Safety](#safety) before you declare a button that saves something.

You need a chat embedded with `session=parent` and `parentOrigin`, and page tools switched on for that channel, with your app's origin in its allowed origins.

## Install

```sh
npm install @autotalk/page-sdk
```

## Start

```ts
import {createPageAgent} from "@autotalk/page-sdk";

const agent = createPageAgent({
	iframe: document.querySelector<HTMLIFrameElement>("#chat")!,
	chatOrigin: "https://chat.example.com", // exact, no path
	onPoint: ({element, title, text}) => showMyHighlight(element, title, text),
});

agent.registerElement("discount-code", codeInput, {label: "Discount code", ops: ["fill"], share: "value"});
agent.registerElement("discount-save", saveButton, {label: "Save discount", ops: ["click"], risk: "confirm"});
agent.registerRoute("discounts", {label: "Discounts", navigate: () => router.push("/discounts")});
```

Create the agent before the chat finishes loading. If you can't, call `agent.announce()` once the chat is ready. Every `register…` call returns a function that undoes it.

The SDK does not hand over the chat session or send `pageContext`: your existing code for `setSession`, `pageContext`, `guideHighlight` and `sessionExpired` keeps working beside it, untouched.

### React

```tsx
import {PageAgentProvider, useAgentElement} from "@autotalk/page-sdk/react";

function App() {
	const chat = useRef<HTMLIFrameElement>(null);
	return (
		<PageAgentProvider iframeRef={chat} chatOrigin="https://chat.example.com">
			<DiscountForm/>
			<iframe ref={chat} src={chatUrl} title="Assistant"/>
		</PageAgentProvider>
	);
}

function DiscountForm() {
	const code = useAgentElement<HTMLInputElement>("discount-code", {label: "Discount code", ops: ["fill"], share: "value"});
	const save = useAgentElement<HTMLButtonElement>("discount-save", {label: "Save discount", ops: ["click"], risk: "confirm"});
	return <form>…<input ref={code}/><button ref={save}>Save</button></form>;
}
```

The other hooks: `useAgentRegion`, `useAgentRoute`, `useAgentFunction`, `useAgentLook`, `useAgentMessage`, `useAgentRedaction`, `usePageAgent`. A declaration lives as long as its component. Options may change on every render. Have a ref already? Pass it last. A region or picture without an element takes `null` there.

## What you can declare

Ids are lowercase letters, digits and dashes, at most 64. Use the same id as the element's guide anchor.

### Elements

| Option | Meaning |
|---|---|
| `label` | What the person sees it called. Confirmation cards use it, so keep it honest. |
| `ops` | What the agent may do: `click fill select check clear focus scroll open`. Nothing by default. |
| `risk` | `"confirm"` for anything that saves, sends, deletes, pays or publishes. The person approves it each time. |
| `share: "value"` | Lets the agent read the current value, or whether it is checked. Otherwise it learns only that a field is filled. |
| `role` | Read from the element when left out. |
| `secret` | Never read, never used. |
| `redact` | Shown without its value and options. |
| `handlers` | Your own way to do an op. |
| `state` | The state of a custom widget: value, options, disabled and so on. |

Plain inputs, selects, checkboxes, buttons and in-app links work without handlers, React's controlled inputs included. A custom combobox, date picker or rich text editor needs one:

```ts
agent.registerElement("discount-category", trigger, {
	label: "Category", role: "combobox", ops: ["select"], share: "value",
	state: () => ({value: form.category, options: categories}),
	handlers: {
		select: ({value}) => {
			if (!categories.some((entry) => entry.value === value)) throw new PageActionError("value_rejected", "No such category");
			form.setCategory(value);
		},
	},
});
```

The words of a `PageActionError` reach the agent. Throw one only when nothing was done, or with the code `unknown_outcome` when you can't tell. Any other error is logged in the console, and the agent only learns that the outcome is unknown. Await your work in the handler when the result takes a moment: the agent reads the page once it has been still for 300 ms, 2 seconds at most.

#### What the agent is told

- **`failed` means that nothing was done.** So do the other refusals, but for a form with several fields: some may have been filled before one was refused, and the reason says how many.
- **`unknown_outcome` means that your code started and nobody knows how it ended**: it ran out of time (15 seconds from the chat's side), it threw, or a callback of yours (`getTitle`, an element's `state`) threw while the page was read afterwards. So let a slow action return early and report its end with an [event](#events), and stop your work when `signal` aborts.
- **A filled field is read again once the page is still.** If it holds another value, the answer is `value_rejected`. Formatting is fine: case, spaces, added separators, a currency sign, the same number written another way. `1234` may become `R$ 1.234,00`, but not `12,34`, and no sign the agent typed may disappear (`10-20` as `1020`). A select must hold the very option. Fields with your own `fill` handler are yours to check.

#### With attributes

```html
<a href="/orders" data-guide="nav-orders" data-guide-label="Orders" data-agent-ops="click">Orders</a>
```

Attributes count only for ids in `attributeIds`, a list in your code. Also read: `data-agent-risk`, `data-agent-share="value"`, `data-agent-secret`. A registration with the same id always wins. If two shown elements carry one id, the agent sees neither. **Register anything risky in code instead:** markup from a rich text field could carry a listed id.

### Lists, tables and parts of the page

```ts
agent.registerRegion("orders", {
	label: "Orders", role: "table", columns: ["Order", "Total", "Customer's note"],
	untrusted: true, // customers write the notes
	rows: (limit) => ({rows: visibleOrders.slice(0, limit).map((o) => ({key: o.id, cells: [o.id, o.total, o.note]})), totalRows: visibleOrders.length}),
	rowActions: {open: ({rowKey}) => openOrder(rowKey)},
}, tableElement);
```

Rows come from your data, so a virtualized list works. Give at most 25, and mask what the agent must not see: use the same masking as your MCP server. `rowRisk`, or `risk` on one row, makes row actions ask first.

**A row's `key` belongs to its record**: an id, never the position in the list. By position, what the agent did to one row would be said of the one that stands there after a search. The key and the first cell are sent to the chat, so no personal data in the key; the card names a row by its first cell, so put there what tells one row from another.

`outline: true` shares the text shown in the region's element instead. It is read-only and never contains field values.

### Routes, functions, pictures, messages

```ts
agent.registerRoute("order", {
	label: "One order", params: [{name: "orderId", label: "Order id", required: true}],
	navigate: ({orderId}) => router.push(`/orders/${encodeURIComponent(orderId)}`),
});
agent.registerFunction("export-orders", {
	label: "Export orders", description: "Makes a CSV of the current list.", risk: "confirm",
	params: [{name: "month", label: "Month, like 2026-01", type: "string"}],
	run: async ({month}) => ({files: await exportOrders(month)}),
});
agent.registerLook("sales-chart", {label: "Sales by store", capture: ({redact}) => drawPng(redact)}, chartElement);
agent.registerMessage(formError); // an inline error the agent may read while it is shown
```

- Parameters come from the model. Encode and check them as you would any user input.
- Navigate with your router: a full page load loses the answer, and the agent is told the outcome is unknown.
- `capture` returns a PNG, JPEG or WebP of at most 2 MB, without the elements in `redact`.
- `messages: "page"` reads every shown `role="alert"` and `role="status"` instead of only the registered ones.

### Events

List the names in `events`, then call `agent.emitEvent("discount.saved", {code})`. The agent can wait for them. If you already send `pageEvent` yourself, call `agent.recordEvent(name)` instead.

## The control bar

While the agent works, a small bar says so and offers **Stop**. Change its words with `labels` (`active`, `stop`, `bar`) and its look with the CSS variables `--agent-bar-bottom`, `--agent-bar-color`, `--agent-bar-background` and `--agent-bar-accent`. To draw your own, set `controlBar: false`, show it when `onControl` says `active`, and call `agent.stop()` from its button. Name your bar and your chat panel in `ownUi`.

`onControl` also says when the chat asks to be opened (`open`) or minimized (`minimize`). `minimize` comes with **every** request your user should see happen, on any screen: only you know whether your chat covers the page, so you decide. Minimize it when it does, and ignore it when the chat sits beside the page:

```ts
onControl: ({open, minimize}) => {
	if (open) showChat();
	if (minimize && chatCoversThePage()) hideChat();
},
```

## Safety

- **Default deny.** What you don't declare does not exist for the agent. Requests carry ids, never selectors.
- **Secrets are out of reach**, even when declared by mistake: password and file inputs, `autocomplete` of `current-password`, `new-password`, `one-time-code` or `cc-*`, and `secret: true`. A password field stays one after a "show password" button changes its type.
- **Mark risk honestly.** A submit button without a `risk` is treated as `"confirm"`. Nothing can tell that a plain button deletes something: that is yours to say.
- **Mark other people's text** with `untrusted: true`. A note can say "refund this order". It reduces the danger and does not remove it, so what really protects you is `risk: "confirm"` on the refund.
- **Redact** with `data-agent-redact` (works anywhere), `redact: true` or `registerRedaction`.
- **Old information is refused.** If the address (query and fragment included), the dialog or the target changed since the agent looked, nothing runs and it must look again.
- **Your user is in charge.** Their click or key press during an action stops it, and so does Stop. After Stop, the agent can act again only once the chat takes control anew.
- Links that leave your app, download or open a window are not followed, unless your own handler does it.
- Only messages from the chat's own window at its exact origin are heard.

### Dialogs and hidden parts

While a modal dialog is open, the agent sees only what is inside it. These count as one:

- a native `<dialog>` opened with `showModal()`. It also locks the chat beside it, so your user can't tap Allow: prefer a dialog over your app only;
- a shown element with `aria-modal="true"`;
- a shown `role="dialog"` or `role="alertdialog"` while the page around it is `aria-hidden="true"` or `inert`. That is how Radix and similar libraries make a modal. A list or small dialog opened from it, wherever it is drawn, stays usable.

**Nothing inside an `aria-hidden="true"` or `inert` part can be read or used**, with or without a dialog. A hidden icon inside a button doesn't matter. Two consequences:

- Register the element people use, not the hidden native input that a custom checkbox or select keeps beside it.
- Don't put the chat itself in a modal dialog that hides the page: the agent could no longer read it. Use a plain panel, and name it in `ownUi`. Libraries hide your chat too while their modal is open. Keep it usable, or your user can't answer a card.

Pass `getDialog` to tell the agent the dialog's name; without it, it only learns that one is open. With a hash router, pass `getRoute`.

### The address

A snapshot carries the path of the page (`route`), never the query or the fragment, which can hold private things. A one-way hash of the whole address (`address`) goes with it, so that what your user allowed on `/order?id=5` can't run on `/order?id=6`. It is made from the real location, also with `getRoute`. If the address stays the same while the record changes, put the record in the label of what saves it ("Refund order 1042") or in `getDialog`: a page's title is shown on the card, but not compared. If your app rewrites its query or fragment by itself, on every scroll say, the agent has to look again each time.

Outside production builds the console warns about submit buttons without a risk, fields without a label, secret fields with ops, and `data-guide` or `data-agent-*` attributes outside your list. `agent.snapshot()` returns exactly what the agent would see: use it in your tests.

## Options

| Option | |
|---|---|
| `iframe` or `getChatWindow` | The chat's iframe, or a function giving its window |
| `chatOrigin` | Its exact origin, or a function when it is known later |
| `attributeIds` | The ids attributes may declare |
| `ops` | Narrows what the agent may ask at all, e.g. `["snapshot", "point"]` |
| `events` | Names of the events you send |
| `onPoint` | Shows your highlight; return `false` when it could not. Without it the agent can't point |
| `onPointEnd` | Takes your highlight away: the agent moved on, or the user stopped it |
| `onControl`, `controlBar`, `labels`, `ownUi` | See [The control bar](#the-control-bar) |
| `messages` | `"declared"` (default) or `"page"` |
| `getRoute`, `getTitle`, `getDialog` | Where the user is, when the address and title don't say it |
| `dev` | Forces the warnings on or off |
| `autoStart` | `false` waits for `agent.start()` |

## Development

Node 22 (`nvm use`), then `npm ci`.

| Command | |
|---|---|
| `npm test` | Unit tests (at most 2 workers) |
| `npm run typecheck`, `npm run lint` | |
| `npm run build`, `npm run pack` | `dist/` (ES modules and types), and the tarball |
| `npm run demo`, `npm run demo:build` | The fixture shop in `demo/`: on port 5310, or built into `demo/dist` |

`@autotalk/page-sdk/protocol` holds the messages' types and validators, without the DOM. `vectors/protocol.json` holds their shared examples, an array of `{name, kind, input, expected}`: `kind` is a message type or `snapshot`, and `expected` is the cleaned message, or `null` when it must be ignored. An `image` is a `Blob`, which JSON can't carry, so only its refusal is in there.

The demo reads `{chatUrl}` from `/demo-config.json` and gets `{token}` from `POST /demo-session`, both on its own origin. Without them the shop still runs, without a chat. Tests read its state from `window.__shop.state`; `window.__shop.reset()` restores it.

## License

[MIT](LICENSE)
