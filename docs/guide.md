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

## The relay

Some networks don't allow a direct connection between two PCs. Then your server
passes the encrypted picture on by itself. You don't have to set up anything, but
both PCs need app version 0.1.5 or newer.

**It's free, with a daily limit.** On Cloudflare's free plan, everything on your
server shares 100,000 requests a day. The relay uses up to three quarters of that
and then stops until midnight UTC, so the rest keeps working. That's about 2 hours
a day while the mouse or the picture moves all the time, and longer when it
doesn't. Direct connections don't count. `/admin/server` shows how much of today's
amount is used.

**If you need more,** there are two ways:

- **A TURN key.** On your server's page, open **Need more?** under **This server**.
  It leads you to Cloudflare, where you make a TURN key, and you paste its two
  values. It includes 1,000 GB for free, then costs $0.05 per GB
  ([details](https://developers.cloudflare.com/realtime/turn/faq/)). Your server
  then uses that instead of its own relay, and it's also a bit faster.
- **A paid Workers plan.** Set the variable `RELAY_MESSAGES_PER_DAY` to more than
  1500000. Cloudflare bills 20 messages as one request
  ([prices](https://developers.cloudflare.com/durable-objects/platform/pricing/)).

On a server without a lock, anyone who knows its address can use the relay. Each
device ID can ask for it at most 20 times an hour, but nothing limits how many IDs
someone makes. So lock your server. Without a TURN key, the worst that can happen is
that the relay stops for the day. With one, watch your usage, and delete the TURN
key to stop it.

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
