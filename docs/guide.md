# Guide for owners of a server

You have [made your own server](../README.md#make-your-own-server). Here is what you can do with it.

## Use it in the app

You need popdesk build 103 or newer. Look at your server's address, such as
`https://popdesk-signal.your-name.workers.dev`. Open **Settings** in the app, and under
**Server** type the part that is `your-name` here. If you gave the Worker another name
or have your own domain, type the whole address instead. Your PC gets a new ID on your
server.

Friends on other servers can call you with your username and its key. Or give them
your ID together with your server, such as `123 456 789 @ your-name`.

## Lock it (recommended)

Without a lock, anyone who knows the address can live on your server and use its
relay. On your server's page, press **Lock it** under **This server**. You get a key,
and only PCs that have it can live there. Type it in the app under **Settings**,
below the server, on your own PC too.

Everyone else can only visit, to call a PC that lives on your server. Visitors get
no relay from you and can't reach each other. A new or removed lock can take 20
seconds to work everywhere, and PCs that are connected stay until they reconnect.

## Add a relay (recommended)

Without a relay, two PCs can only connect if their networks allow a direct
connection. On your server's page, open **Add a relay** under **This server**. It
leads you to Cloudflare, where you make a TURN key, and you paste its two values.

**What it can cost:** the relay includes 1,000 GB for free, then costs $0.05 per
GB ([details](https://developers.cloudflare.com/realtime/turn/faq/)). On a server
without a lock, anyone who knows its address can use the relay. Each device ID
gets at most 20 relay logins an hour, but nothing limits how many IDs someone
makes. So lock your server, watch your usage, and delete the TURN key to stop the
relay.

## Your server's page

`/admin` shows how many PCs are online, the last call and its length, and the
time in calls for each day. You can give each PC a name, or forget it together
with its calls. `/admin/devices`, `/admin/calls` and `/admin/server` show only that
part. A PC shows up when it connects, so close popdesk and open it again if one is
missing.

The lengths are measured, not guessed: during a call, the app tells its own
server every minute how long the PCs have really been connected, and once more at
the end. This needs app version 0.1.4b or newer. Calls are deleted after 90 days.

The page can't show names of people, codes, passwords, screens or files, because
the server never gets them. Tell the people who use your server what you can see.

## If you forget your password

1. Open your Worker in the [Cloudflare dashboard](https://dash.cloudflare.com/?to=/:account/workers-and-pages),
   and add a secret called `ADMIN_KEY` in its settings, with at least 20 characters.
2. Sign in to your server's page with it, and choose a new password under **This
   server**.
3. Delete the secret again.

## Optional: send visitors to your website

People who open the server's address in a browser can be sent to your website. Add a
secret called `WEBSITE` to your Worker in the Cloudflare dashboard, with an address
such as `https://example.com`. The path is kept, so `/download` leads to
`https://example.com/download`.
