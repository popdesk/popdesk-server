# Contribute to popdesk server

Thank you for being here! You don't have to be an expert. Questions are welcome too.

## Ideas and bugs

Look through the [issues](https://github.com/popdesk/popdesk-server/issues) first, and open
a new one if yours isn't there. For anything bigger than a small fix, please ask in an issue
before you write code, so your work isn't for nothing.

Never post a real ID, code, password or key. Report security problems
[in private](SECURITY.md).

## Change the code

You need [Node.js](https://nodejs.org) 22.19 or newer.

```sh
npm ci
npm run dev         # run it on your PC, at http://localhost:8787
npm test            # test it
npm run typecheck
npm run deploy      # put it on your own Cloudflare account
```

`npm run dev` uses a database on your PC. These secrets of the Worker win over what's
set on the page: `SERVER_KEY` for the lock, and `TURN_KEY_ID` and `TURN_KEY_API_TOKEN`
for the relay.

| Path | What it does |
|---|---|
| [`src/index.ts`](src/index.ts) | Connects the PCs with each other, and looks after usernames |
| [`src/admin.ts`](src/admin.ts) | The owner's page |
| [`src/styles.ts`](src/styles.ts) | Its look, the same as the website |
| [`src/owner.ts`](src/owner.ts) | The owner's password |
| [`src/session.ts`](src/session.ts) | The cookie that keeps the owner signed in |
| [`src/settings.ts`](src/settings.ts) | The lock and the relay |
| [`src/records.ts`](src/records.ts) | The database |
| [`public`](public) | The page's fonts |

## Send a pull request

1. Keep it small, with one change at a time.
2. Add a test for what you changed. Run `npm test` and `npm run typecheck`.
3. Write simple words, in the code and on the page. The name is always written popdesk.
4. Agree to the [contributor agreement](CLA.md). There's a box for it in the pull request.

Some things to keep in mind:

- The owner's page works without scripts, and loads nothing from other websites.
- The server must never learn more about people than it has to.
- Older versions of the app have to keep working.
- Don't add files to `.github/workflows`. Cloudflare's GitHub app isn't allowed to copy
  them, so they could break the one-click setup.
