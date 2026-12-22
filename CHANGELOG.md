# Changelog

## 0.3.0

The first public release.

- Declare the elements, regions, routes, functions and pictures of your page that an AutoTalk chat agent may read and use. What you don't declare does not exist for it.
- Actions run in your own code, one at a time, and your user can stop them. Anything marked `risk: "confirm"` asks your user every time.
- Passwords, card data, one-time codes and files stay out of reach, even when declared by mistake.
- React hooks at `@autotalk/page-sdk/react`, and the message types and validators at `@autotalk/page-sdk/protocol`.

```sh
npm install @autotalk/page-sdk
```
