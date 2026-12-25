# @autotalk/page-sdk

Your AutoTalk chat agent, embedded in your web app, can read the page your user is on, point at things, open screens, fill fields and press buttons. The SDK **finds all of that by itself**. You say what is private, and declare what needs other treatment. Your user is asked before a button that says it saves, sends or deletes is pressed, and before what [you mark](#when-your-user-is-asked).

It runs with your user's full rights, and what the page shows goes to the agent. Read [What is private](#what-is-private) and [Safety](#safety) before you switch it on.

You need a chat embedded with `session=parent` and `parentOrigin`, and page tools switched on for that channel, with your app's origin in its allowed origins. The package is ES2022: Chrome and Edge 92, Firefox 90, Safari 15.4, or later.

## Install

```sh
npm install @autotalk/page-sdk
```

## Start

```ts
import {createPageAgent} from "@autotalk/page-sdk";

createPageAgent({
	iframe: document.querySelector<HTMLIFrameElement>("#chat")!,
	chatOrigin: "https://chat.example.com", // exact, no path
});
```

That is all it takes. Create it before the chat finishes loading. If you can't, call `agent.announce()` once the chat is ready.

`createPageAgent({…, automatic: false})` leaves the agent only what you [declare](#declaring).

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

The other hooks: `useAgentRegion`, `useAgentRoute`, `useAgentFunction`, `useAgentLook`, `useAgentMessage`, `useAgentRedaction`, `useAgentHarmless`, `useAgentAsk`, `usePageAgent`. A declaration lives as long as its component. Options may change on every render. Have a ref already? Pass it last. A region or picture without an element takes `null` there.

## What is private

The agent reads what your user sees, typed values included, whenever it takes a look. Mark what it must not have:

```html
<section data-agent-redact>…</section>
```

Nothing inside is read, and nothing inside can be used. In code, `agent.registerRedaction(element)` or `useAgentRedaction()` does the same.

- **Always out of reach:** password and file fields, `autocomplete` of `current-password`, `new-password`, `one-time-code` or `cc-*`, fields whose name says that they hold a password, a card number or a one-time code, and what your user can't see: hidden, folded to nothing or pushed off the page. Text for screen readers is read.
- **Hidden wherever they stand:** what looks like an API key, a session token or a card number. It catches what you forgot. Don't count on it: mark the part.
- **A menu, tip or dialog that is drawn elsewhere on the page is not inside the part that opened it.** Mark it too.
- `agent.snapshot()` returns exactly what the agent sees. Look at it on each kind of screen, and put it in your tests.
- A part with `aria-busy="true"` reads as "still loading". Set it while you load, so that a zero isn't taken for an answer. After an action the agent waits for it, up to 8 seconds.

## When your user is asked

**Before the agent saves, sends, deletes or pays.** Everything else it does at once: it opens screens, fills in fields and presses other buttons.

| What the agent uses | Your user is asked |
|---|---|
| Submit buttons, buttons without a name or with a price, buttons with only an icon (but for plain ones: an arrow, a magnifying glass, a menu, an X outside a row), and those whose words or icon say that they save, send, delete, pay, import, cancel or sign out. Links that say that they delete, cancel or sign out, or that pay a sum they name | Every time |
| What you marked with a risk | Every time, whatever you set below |
| Anything else: links, tabs, menus, fields, choices, other buttons | No |

It reads the words in English, Portuguese and Spanish. **A button that saves or deletes and doesn't say so is pressed without a question, so mark it:** `data-agent-risk="confirm"` on an element, or around several. Look for switches that take effect at once, a "Generate", a tick that saves.

### More questions, or none

`ask` says how much happens without one, in your code only:

```tsx
<PageAgentProvider iframeRef={chat} chatOrigin="https://chat.example.com" ask="never">
```

| `ask` | Your user is asked |
|---|---|
| `"important"`, the default | Before it saves, sends, deletes or pays |
| `"never"` | Only before what you marked with a risk |
| `"always"` | Also before the agent first uses the page, once per chat, and the first time for each button that nothing explains |

For one part of the page, use `useAgentAsk`, or `agent.registerAsk(element, "never")` without React:

```tsx
function Tasks() {
	const area = useAgentAsk<HTMLDivElement>("never");
	return <div ref={area}>…</div>;
}
```

- **The closest part counts.** So the app can be `"never"` while payments are `"important"`. Of two on one element, the stricter counts.
- **A dialog or menu belongs to the part whose button opened it**, wherever it is drawn, if it is a `<dialog>` or has the role `dialog`, `alertdialog`, `menu` or `listbox`. If it stands inside another part, the stricter of the two counts.
- **When nobody can say which button it was, the strictest setting in your code counts**, also one of a part that has left the page: it was open from the start, a shortcut or your own code opened it, it came more than a second after the last press, or buttons of parts with another setting were pressed in the ten seconds before. Only one that opens by itself within a second of a press is taken for that button's.
- **If such a dialog stands inside a part, that part's setting counts, and never less than that of any button pressed in the ten seconds before.** One that a timer, your server or a function of yours opens there, with no press before it, has only the part's: register it when it needs more. So does one that is open already when they change what it shows.
- **A list or menu that is always there** also takes the setting of the buttons pressed beside it, and keeps it: each may have changed what it shows. Register it to give it one of its own.
- **Give what you lay over the page one of those roles.** Without one, a box inside your app's own element has the setting of the part it stands in, or of the whole app, whatever opened it. For a box beside your app's element, the strictest setting counts, and that goes for a bar with a fixed place there too, once one of your parts has been on the page. To be sure, register the content of the dialog or the bar itself.
- A mark is not passed on: what a marked button opens needs its own.
- Your company's settings in AutoTalk and your user can want more questions than your code, never fewer.
- There is no attribute for it: any HTML on your page could carry one, also a customer's.

**With `"never"`, a plain submit button is pressed too, and nothing stands between a trick and your data.** If the page shows what other people wrote, such as a customer's note, text in it can talk the agent into deleting or sending something. Keep it for pages where you know every word, and mark what must never happen by mistake.

`agent.registerHarmless(element)`, or `useAgentHarmless()` in React, says that nothing in there changes anything by itself: a filter, "Show details". With `"always"`, its buttons are then covered by the one permission per chat. It also lets an agent use them that may do nothing that needs a confirmation. It can't lower a submit button or one that says "Delete": [declare](#elements) those with `risk: "none"`.

**Give every button a name.** One that is only an icon needs an `aria-label`: without it the agent can't tell what it does, and most of them ask every time. Outside production builds the console lists those without one, icons included.

## Declaring

Declare what the SDK can't know. What you declare replaces what it would find in the same place.

| Declare | When |
|---|---|
| [An element](#elements) | It needs your own code to be used (a date picker, a map), a better name, or another risk |
| [A list](#lists-tables-and-parts-of-the-page) | You have more rows than the page draws, or names the agent must not see |
| [A route](#routes-functions-pictures-messages) | The agent should reach a screen from anywhere, not only where there is a link to it |
| [A function](#routes-functions-pictures-messages) | Something no button does |

Ids are lowercase letters, digits and dashes, at most 64. Use the same id as the element's guide anchor.

**A save you didn't declare has no end the SDK can wait for.** It reads the page once that has been still for a second, 3 at most, and the agent is told to look there for how it went. So show the result on the page, in a `role="alert"` or `role="status"`. For a sure answer, give the button a `handlers.click` that returns the promise of your save.

### Elements

| Option | Meaning |
|---|---|
| `label` | What the person sees it called. Confirmation cards use it, so keep it honest. |
| `ops` | What the agent may do: `click fill select check clear focus scroll open`. Nothing by default. |
| `risk` | `"confirm"` for anything that saves, sends, deletes, pays or publishes. The person approves it each time. Left out, that holds for a submit button and for one whose words say so. |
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

`data-guide` alone gives an element the SDK finds its id. To **declare** an element with attributes, its id must be in `attributeIds`, a list in your code. Also read: `data-agent-risk`, `data-agent-share="value"`, `data-agent-secret`. A registration with the same id always wins. If two shown elements carry one id, the agent sees neither. **Register anything risky in code instead:** markup from a rich text field could carry a listed id. In automatic mode `data-agent-risk="none"` does nothing.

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
- Navigate with your router where you have one. When an action loads a new page, that page answers for it, if it has the SDK too.
- `capture` returns a PNG, JPEG or WebP of at most 2 MB, without the elements in `redact`.
- `messages: "page"` reads every shown `role="alert"` and `role="status"` instead of only the registered ones.

### Events

List the names in `events`, then call `agent.emitEvent("discount.saved", {code})`. The agent can wait for them. If you already send `pageEvent` yourself, call `agent.recordEvent(name)` instead.

## The control bar

While the agent works, a small bar says so and offers **Stop**. Change its words with `labels` (`active`, `stop`, `bar`) and its look with the CSS variables `--agent-bar-bottom`, `--agent-bar-color`, `--agent-bar-background` and `--agent-bar-accent`. To draw your own, set `controlBar: false`, show it when `onControl` says `active`, and call `agent.stop()` from its button. Name your bar, your chat panel and the button that opens it in `ownUi`.

`onControl` also says when the chat asks to be opened (`open`) or minimized (`minimize`). `minimize` comes with **every** request your user should see happen, on any screen: only you know whether your chat covers the page, so you decide. Minimize it when it does, and ignore it when the chat sits beside the page:

```ts
onControl: ({open, minimize}) => {
	if (open) showChat();
	if (minimize && chatCoversThePage()) hideChat();
},
```

## Safety

- **The agent reads what your user sees**, and other people may have written it: names, notes, messages. All of it is quoted to the model as data. That reduces the danger and does not remove it, so what really protects you is that your user is asked. With `ask: "never"` that protection is gone. Requests carry ids, never selectors.
- **A button stays with its record.** Its id is a one-way hash of its name and of all that its row, entry or card holds, private parts included. When another record takes that place, the old id is gone, and nothing is pressed for it. A menu or a dialog belongs to the record whose button opened it, as long as that is sure. The other side of it: a button beside a number that changes all the time, a live price say, has a new id each time. [Declare](#elements) that one. And a button that stands in no row or entry has a new one once something else was pressed, chosen or ticked on the page, because it may be for another customer by then. What your user said yes to is what the question showed them: when the total beside a button is another one by then, the agent has to ask again.
- **Secrets are out of reach**, even when declared by mistake: see [What is private](#what-is-private). A password field stays one after a "show password" button changes its type, or puts another field in its place; one in a web component does once somebody has typed in it. `secret: true`, or `data-agent-secret`, does the same for any field.
- **Mark risk honestly.** A declared button without a `risk` counts as harmless, unless it submits a form or its words say that it saves, sends or deletes. In a declared list, mark other people's text with `untrusted: true`.
- **Other people's HTML can't speak for you.** It can't name your button, nor make one harmless. What it can do is stand on the page and look like a part of it: clean it, as you do for your users.
- **Old information is refused.** If the address (query and fragment included), the dialog or the target changed since the agent looked, nothing runs and it must look again.
- **Your user is in charge.** Their click or key press during an action stops it, and so does Stop. After Stop, the agent can act again only once the chat takes control anew.
- Links that leave your app, download or open a window are not followed, nor are forms sent to another site, unless your own handler does it.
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

Outside production builds the console warns about buttons and fields without a name, `data-agent-risk="none"`, submit buttons declared without a risk, other people's text where nothing is asked, secret fields with ops, and `data-agent-ops` or `data-agent-share` on ids outside your list.

## Options

| Option | |
|---|---|
| `iframe` or `getChatWindow` | The chat's iframe, or a function giving its window |
| `chatOrigin` | Its exact origin, or a function when it is known later |
| `automatic` | `false` leaves the agent only what you declare. On by default |
| `ask` | How much your user is asked: [`"important"`, `"never"` or `"always"`](#more-questions-or-none), or a function. When its answer changes, call `agent.refresh()` |
| `attributeIds` | The ids attributes may declare |
| `ops` | Narrows what the agent may ask at all, e.g. `["snapshot", "point"]` |
| `events` | Names of the events you send |
| `onPoint` | Shows your own highlight; return `false` when it could not. Without it a plain frame is drawn: change its colour with `--agent-outline-color` |
| `onPointEnd` | Takes your highlight away: the agent moved on, or the user stopped it |
| `onControl`, `controlBar`, `labels`, `ownUi` | See [The control bar](#the-control-bar) |
| `messages` | With `automatic: false`: `"declared"` (default) or `"page"`. Automatic mode reads every shown alert and status |
| `getRoute`, `getTitle`, `getDialog` | Where the user is, when the address and title don't say it |
| `dev` | Forces the warnings on or off |
| `autoStart` | `false` waits for `agent.start()` |

## Development

Node 22 (`nvm use`), then `npm ci`.

| Command | |
|---|---|
| `npm test` | Unit tests (at most 2 workers) |
| `npm run test:browser` | What only a real browser can tell. Once before: `npx playwright install chromium` |
| `npm run typecheck`, `npm run lint` | |
| `npm run build`, `npm run pack` | `dist/` (ES modules and types), and the tarball |
| `npm run demo`, `npm run demo:build` | The fixture shop in `demo/`: on port 5310, or built into `demo/dist` |

`@autotalk/page-sdk/protocol` holds the messages' types and validators, without the DOM. `vectors/protocol.json` holds their shared examples, an array of `{name, kind, input, expected}`: `kind` is a message type or `snapshot`, and `expected` is the cleaned message, or `null` when it must be ignored. An `image` is a `Blob`, which JSON can't carry, so only its refusal is in there.

The demo reads `{chatUrl}` from `/demo-config.json` and gets `{token}` from `POST /demo-session`, both on its own origin. Without them the shop still runs, without a chat. Tests read its state from `window.__shop.state`; `window.__shop.reset()` restores it.

## License

[MIT](LICENSE)
