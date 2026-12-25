# Changelog

## 0.5.0

**You decide how much your user is asked.** AutoTalk now asks only before the agent saves, sends, deletes or pays. Until now it also asked before it first used the page, and for each button that nothing explains. That holds for every page, also with an earlier version of this SDK. **So mark each button that saves or deletes and doesn't say so** with `data-agent-risk="confirm"`: until now its first press was asked about.

- `ask: "never"` lets the agent do everything at once, but for what you marked. `ask: "always"` brings the earlier questions back.
- `registerAsk(element, …)`, and `useAgentAsk(…)` in React, say it for one part of the page. The closest one counts. A dialog or menu belongs to the part whose button opened it; when that is not sure, the strictest setting in your code counts. Give what you lay over the page the role `dialog`, `alertdialog`, `menu` or `listbox`.
- A button with only an icon now asks every time, unless the icon plainly just shows, opens or closes something. Give it an `aria-label`: the console lists those without one.
- A declared button without a `risk` asks when its words say that it saves, sends or deletes, and when it stands in a part marked `data-agent-risk="confirm"`, also with `automatic: false`. So do the rows of a declared list in such a part.
- `ask` takes an AutoTalk server that knows it. An earlier one asks as before.

## 0.4.0

**The SDK finds what is on the page by itself.** Until now the agent knew only what you declared. After this update it reads all the text your user sees, and can use the links, fields and buttons on it. **Mark what it must not read before you update**, or pass `automatic: false` to keep things as they were.

- `data-agent-redact` hides a part of the page: nothing in it is read or used. Passwords, card fields, one-time codes and files were always out of reach. Keys and card numbers in the page's text are now hidden too.
- Your user is asked every time before anything that saves, sends, deletes or pays, and the first time before a button that nothing on the page explains. `data-agent-risk="confirm"` makes a button ask every time, and `registerHarmless` leaves the buttons of a harmless part to the one permission per chat.
- A declared button without a `risk` now also asks when its words say that it saves, sends or deletes. `data-agent-risk="none"` no longer does anything in HTML: say `risk: "none"` in code.
- What you declare still works, and replaces what would be found in the same place.
- A click is now sent as a whole press, so components that answer the mouse going down work without a handler. This holds for declared elements too.
- An action that loads a new page is answered by that page, when it has the SDK.
- After something you gave no handler for, the page is read once it has been still for a second, and no part that became `aria-busy` is left: a server's answer is then in it.
- Without `onPoint`, a plain frame is drawn around what the agent points at. The page also outlines what a question in the chat is about.
- It takes an AutoTalk chat that knows automatic mode. With an older one, the agent keeps to what you declared.

## 0.3.0

The first public release.

- Declare the elements, regions, routes, functions and pictures of your page that an AutoTalk chat agent may read and use. What you don't declare does not exist for it.
- Actions run in your own code, one at a time, and your user can stop them. Anything marked `risk: "confirm"` asks your user every time.
- Passwords, card data, one-time codes and files stay out of reach, even when declared by mistake.
- React hooks at `@autotalk/page-sdk/react`, and the message types and validators at `@autotalk/page-sdk/protocol`.

```sh
npm install @autotalk/page-sdk
```
