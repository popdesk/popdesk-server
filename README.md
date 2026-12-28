<div align="center">

<img src=".github/images/logo.svg" width="88" alt="">

# popdesk server

**Your own server for [popdesk](https://popdesk.hamimifty.workers.dev), the free remote desktop app for Windows, Mac and Linux.**<br>
It helps two PCs find each other. It never sees their screens.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/popdesk/popdesk-server)

<picture>
<source media="(prefers-color-scheme: dark)" srcset=".github/images/overview-dark.png">
<img src=".github/images/overview-light.png" alt="The owner's page: 3 of 5 PCs online, the last call, and a chart of the time in calls for each day.">
</picture>

</div>

## Make your own

You need a free [Cloudflare](https://dash.cloudflare.com/sign-up) account and a [GitHub](https://github.com/signup) or GitLab account.

1. Press **Deploy to Cloudflare**, sign in and confirm. All names can stay as they are.
2. Open the address that Cloudflare shows, such as `https://popdesk-signal.your-name.workers.dev`.
3. Choose a name and a password. Do this right away: until then, anyone who finds the address could.

Then [use it in the app](docs/guide.md#use-it-in-the-app) and [lock it](docs/guide.md#lock-it-recommended).

"Too many databases"? Cloudflare's free plan allows 10. Delete one and press the button again.

## What it does

- Connects your PCs, also with friends on other servers.
- Relays the encrypted connection when a network blocks the direct way.
- Shows you which PCs are online and how long their calls were.
- Can be locked, so only your own PCs live there.
- Never gets names of people, codes, passwords, screens or files.

[Guide](docs/guide.md) · [Protocol](docs/protocol.md) · [Contribute](CONTRIBUTING.md) · [Report a security problem](SECURITY.md)

## License

Copyright (C) 2026 [Hamim Hasan Ifty](https://github.com/hamim-ifty). [AGPL-3.0](LICENSE). If you share a changed version, or let others use one over the internet, you have to give them its code under the same license.

The name popdesk and its logo aren't included, so give a changed version another name. The fonts have [their own licenses](public/fonts). For other terms, open an [issue](https://github.com/popdesk/popdesk-server/issues).
