# Changelog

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
