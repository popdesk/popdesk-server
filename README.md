<div align="center">

<img src=".github/images/logo.svg" width="88" alt="">

# popdesk server

**Your own server for popdesk, the free remote desktop app for Windows.**<br>
It helps two PCs find each other. It never sees their screens.

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-1f5eff)](LICENSE)
[![Runs on Cloudflare Workers](https://img.shields.io/badge/runs_on-Cloudflare_Workers-e8590c)](https://workers.cloudflare.com)

[Make your own](#make-your-own-server) · [Guide](docs/guide.md) · [Protocol](docs/protocol.md) · [Contribute](CONTRIBUTING.md) · [Security](SECURITY.md)

<picture>
<source media="(prefers-color-scheme: dark)" srcset=".github/images/overview-dark.png">
<img src=".github/images/overview-light.png" alt="The owner's page: 3 of 5 PCs online, the last call, and a chart of the time in calls for each day.">
</picture>

</div>

## What you get

- **A server that's yours.** It runs in your own Cloudflare account, and the free plan is enough.
- **One click, and nothing to install.** Press a button, choose a password, done.
- **A page for the owner.** See which PCs live there, when they were online, and how long their calls really were.
- **A lock.** With it, only your own PCs can live on your server.
- **Calls between servers.** Friends on other servers can still call you.
- **Privacy.** The screen, mouse and keyboard go straight between the two PCs, or encrypted through Cloudflare's relay. The server never gets names of people, codes, passwords, screens or files.

## Make your own server

You need a free [Cloudflare](https://dash.cloudflare.com/sign-up) account and a
[GitHub](https://github.com/signup) or GitLab account.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/popdesk/popdesk-server)

1. **Press the button**, sign in, and confirm. You can leave all names as they are.
   Cloudflare copies this code to your GitHub or GitLab account, makes the database
   and starts your server.
2. **Open your server.** Cloudflare shows its address when it's done, such as
   `https://popdesk-signal.your-name.workers.dev`.
3. **Choose a name and a password** on the setup page. That's it: PCs can use your
   server now.

Do step 3 right away. Until then, anyone who finds the address could do it.

If Cloudflare says that you have too many databases: the free plan allows 10 of them
in one account. Delete one you don't need, and press the button again.

**Next:** [use it in the app](docs/guide.md#use-it-in-the-app), [lock it](docs/guide.md#lock-it-recommended)
and [add a relay](docs/guide.md#add-a-relay-recommended).

## How it works

```mermaid
sequenceDiagram
    participant A as Your PC
    participant S as popdesk server
    participant B as Other PC
    A->>S: I want to call 987 654 321
    S->>B: Passes on the encrypted message
    B->>S: Answers, once the code is right
    S->>A: Passes on the answer
    A-->>B: Screen, mouse and keyboard, without the server
```

The code is small and has no dependencies at run time. It uses Workers, Durable
Objects and a D1 database. [The protocol](docs/protocol.md) is written down, so you can
also use it for something else.

## Contribute

Ideas, bug reports and code are welcome, and so are beginners.
[CONTRIBUTING.md](CONTRIBUTING.md) shows how to start. Found a security problem? Please
report it [in private](SECURITY.md).

## License

Copyright (C) 2026 popdesk

This program is free software under the [GNU Affero General Public License, version 3](LICENSE).
In short, and without replacing the license:

- You can use it for free, also at work, and you can read, change and share it.
- If you share a changed version, or let others use one over the internet, you have to
  give them its code under the same license.
- It comes without any warranty.

**The name popdesk and its logo aren't part of the license.** You can run your own server
with them. But if you publish a changed version, please give it another name.

Does your company need other terms? The owner of popdesk can offer them: ask in an
[issue](https://github.com/popdesk/popdesk-server/issues).

The fonts Geist and Inter have their own open licenses, next to them in
[`public/fonts`](public/fonts).
