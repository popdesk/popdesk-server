# Protocol

How a PC talks to a popdesk server.

Connect a WebSocket to `/ws?id=<ID>`, with the header
`Authorization: Bearer <secret>`.

- The ID has 9 digits and doesn't start with 0. Pick it at random.
- The secret has at least 32 characters. The first device to use an ID owns it,
  and nobody can use that ID with another secret. Only a hash of it is stored.
- A new connection replaces the older one with the same ID.
- Add `&version=0.1.4b.105` to show the app's version on the owner's page.
- A server that isn't set up yet answers with status 503.
- A locked server also wants its key, in the header `popdesk-key`. Without it, add
  `&visit=1` to the address: that's enough to call a device that lives there.

All messages are JSON text:

| You send | You get |
|---|---|
| `{"t":"send","to":"<ID>","data":…}` | Nothing if it was delivered, or `{"t":"offline","id":"<ID>"}` |
| `{"t":"ice"}` | `{"t":"ice","servers":[…],"relay":true}`, for WebRTC. `relay` is false when only direct connections are possible |
| `{"t":"ice","room":true}` | The same. Without a TURN key it also has `"room":"<32 hex digits>"`, a relay for this call. See below |
| `{"t":"claim","name":"…","key":"…","data":"…"}` | `{"t":"claimed","name":"…"}`, or `taken` |
| `{"t":"find","name":"…","key":"…"}` | `{"t":"found","name":"…","data":"…"}`, or `unknown` for a wrong name or key |
| `{"t":"release","name":"…"}` | `{"t":"released","name":"…"}` |
| `{"t":"call", …}` | Nothing. See below |
| `ping` (plain text) | `pong` |

`claim`, `find` and `release` are for usernames. `name` and `key` are 64 hexadecimal digits that
the device makes from the real name and key with Argon2, and `data` is encrypted,
so the server can read none of them. A device has one name at a time, and a name
is free again after 180 days without a new claim. The released app keeps usernames
on popdesk's own server.

`call` is for the owner's page. A device sends it to its own server, for example
`{"t":"call","with":"<ID>","number":7,"called":true,"seconds":63,"relayed":false,"ping":48,"over":false,"ago":0}`.
The device that calls picks `number`, and both use it. `seconds` is the length so
far, and `ping` is the delay in milliseconds, or `null`. `ago` says how many
seconds ago a call ended, for a device that lost its connection to the server.
Sending the same call again only updates it.

The other device receives `{"t":"message","from":"<ID>","data":…}`. The server
fills in `from`, so it can't be faked. Messages from one device to another arrive
in order.

Mistakes are answered with `{"t":"error","code":"bad_message"}`, or with
`rate_limited` after more than 60 messages at once or 5 a second. A message can
have up to 65,536 characters.

**The server can read `data`.** Encrypt it between the devices, as popdesk does
with a key made from the one-time code.

`/health` answers `{"ok":true}`.

## Relay rooms

Both devices connect a WebSocket to `/relay?room=<room>&side=viewer`, or
`side=host`. Whatever one sends as a binary message goes to the other, unchanged.
Nobody without the room's number can get in, so only send it encrypted.

- A message can have up to 64 KB. Put several packets in one, because messages
  count towards the daily limit. More than 400 a second closes the connection.
- A new connection replaces the older one on the same side, which gets close code
  4000. Code 4001 means today's amount is used up.
- A room is gone after 24 hours. Then, and for a wrong number, the answer is 404.
