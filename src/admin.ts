// The owner's page at /admin. It works without scripts.
import { DEVICE_ID, type Env } from "./index.ts";
import { html, type Markup } from "./html.ts";
import { MAX_PASSWORD, MIN_PASSWORD } from "./owner.ts";
import { CALL_IS_ON_FOR, type CallRow, DAY, DEVICES_PER_PAGE, type DeviceRow, Records } from "./records.ts";
import { messagesPerDay } from "./room.ts";
import { isSame, isSignedIn, MIN_KEY_LENGTH, signIn, signOut } from "./session.ts";
import { logIntoRelay, newServerKey, settingsOf } from "./settings.ts";
import { FONTS, STYLES } from "./styles.ts";

const DAYS_SHOWN = 14;
const CALLS_SHOWN = 50;
const MAX_NAME = 40;

/** /admin shows all parts under each other, and each part has its own address too. */
const PARTS: Record<string, string> = {
  "/admin": "Overview",
  "/admin/devices": "Devices",
  "/admin/calls": "Calls",
  "/admin/server": "This server",
};

export async function admin(request: Request, url: URL, env: Env): Promise<Response> {
  const isPost = request.method === "POST";
  if (!isPost && request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD, POST" } });
  }
  if (url.pathname === "/admin/style.css") {
    return new Response(STYLES, {
      headers: { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "no-cache" },
    });
  }
  if (url.pathname === "/admin/icon.svg") {
    return new Response(ICON, {
      headers: { "Content-Type": "image/svg+xml", "Cache-Control": "no-cache" },
    });
  }
  // Other websites can't press the buttons here.
  if (isPost && request.headers.get("Origin") !== url.origin) {
    return new Response("This didn't come from this server's own page", { status: 403 });
  }
  const records = new Records(env.DB);
  const owner = env.OWNER.getByName("owner");
  const { hasPassword, secret } = await owner.state();
  // Set at Cloudflare, by an owner who forgot the password.
  const ownerKey = env.ADMIN_KEY && env.ADMIN_KEY.length >= MIN_KEY_LENGTH ? env.ADMIN_KEY : "";
  const cookieKey = (secret: string) => `${secret} ${ownerKey}`;

  const action = url.pathname.slice("/admin/".length);
  const form = isPost ? await request.formData() : new FormData();
  const field = (name: string) => String(form.get(name) ?? "").trim();
  const newName = field("name").replace(/\s+/g, " ").slice(0, MAX_NAME);
  const typed = String(form.get("password") ?? "");

  if (!hasPassword && !ownerKey) {
    const name = newName || (await records.settings(true)).get("name") || accountOf(url);
    if (!isPost) return page(SET_UP, setUpForm(name));
    if (action !== "setup") return page(SET_UP, setUpForm(name), 403);
    const wrong = newName ? wrongPassword(typed, form.get("again")) : "Give your server a name.";
    if (wrong) return page(SET_UP, setUpForm(name, wrong), 400);
    if (await owner.claim(typed)) await records.set({ name: newName });
    // Pressing the button twice is fine.
    else if ((await owner.check(typed, addressOf(request))) !== "right") return page("Already set up", taken, 409);
    return go("/admin", { "Set-Cookie": await signIn(cookieKey(secret)) });
  }

  if (isPost && (action === "sign-in" || action === "setup")) {
    const isKey = ownerKey !== "" && (await isSame(ownerKey, typed, ownerKey));
    const answer = isKey ? "right" : await owner.check(typed.slice(0, MAX_PASSWORD + 1), addressOf(request));
    if (answer === "right") return go("/admin", { "Set-Cookie": await signIn(cookieKey(secret)) });
    return answer === "wait"
      ? page("Sign in", signInForm(hasPassword, "That was wrong too often. Wait an hour, then try again."), 429)
      : page("Sign in", signInForm(hasPassword, "That isn't right. Try again."), 403);
  }
  if (!(await isSignedIn(request, cookieKey(secret)))) {
    return page("Sign in", signInForm(hasPassword), isPost ? 403 : 200);
  }

  if (isPost) {
    const id = field("id");
    if (action === "sign-out") return go("/admin", { "Set-Cookie": signOut() });
    if (action === "server" && newName) {
      await records.set({ name: newName });
      return go("/admin");
    }
    if (action === "rename" && DEVICE_ID.test(id)) {
      await records.rename(id, newName);
      return go("/admin/devices");
    }
    if (action === "forget" && DEVICE_ID.test(id)) {
      await records.forget(id);
      return go("/admin/devices");
    }
    if (action === "password") {
      const wrong = wrongPassword(typed, form.get("again"));
      if (wrong) return page("Password not changed", problem(wrong), 400);
      await owner.change(typed);
      const { secret } = await owner.state();
      return go("/admin/server", { "Set-Cookie": await signIn(cookieKey(secret)) });
    }
    if (action === "lock" || action === "unlock") {
      await records.set({ "server-key": action === "lock" ? newServerKey() : null });
      return go("/admin/server");
    }
    if (action === "relay") {
      const relay = { id: field("relay-id"), token: field("relay-token") };
      const works = relay.id && relay.token && (await logIntoRelay(relay).catch(() => null));
      if (!works) return page("Relay not added", problem("Cloudflare doesn't know this key. Copy both values again."), 400);
      await records.set({ "relay-id": relay.id, "relay-token": relay.token });
      return go("/admin/server");
    }
    if (action === "no-relay") {
      await records.set({ "relay-id": null, "relay-token": null });
      return go("/admin/server");
    }
    return page("Something is missing", problem("Go back and try again."), 400);
  }
  if (!Object.hasOwn(PARTS, url.pathname)) return page("Not found", problem("There's no such page."), 404);
  const serverName = (await records.settings(true)).get("name");
  if (serverName === undefined) return page("Name your server", nameForm(accountOf(url)));
  return page(serverName, await overview(records, env, request, url, serverName), 200, url.pathname);
}

function wrongPassword(password: string, again: unknown): string | null {
  if (password.length < MIN_PASSWORD) return `The password needs at least ${MIN_PASSWORD} characters. A few words are easy to remember.`;
  if (password.length > MAX_PASSWORD) return `The password can have at most ${MAX_PASSWORD} characters.`;
  return password === again ? null : "The two passwords aren't the same.";
}

/** Whoever has one IPv6 address has billions, so those count by the network. */
function addressOf(request: Request): string {
  const address = request.headers.get("CF-Connecting-IP") ?? "";
  return address.includes(":") ? address.split(":").slice(0, 4).join(":") : address;
}

const go = (path: string, headers: Record<string, string> = {}) =>
  new Response(null, { status: 303, headers: { Location: path, "Cache-Control": "no-store", ...headers } });

/** Two screens, and the pointer that works on both. */
const MARK = html`<rect x="11" y="3" width="18" height="15" rx="4" fill="#e8590c"/>
<rect x="2" y="9" width="21" height="18" rx="5" fill="#1f5eff" stroke="#fff" stroke-width="1.5"/>
<path d="M9 13.2v9.6l2.7-2.5 1.8 3.9 2-.9-1.8-3.8h3.7z" fill="#fff"/>`;
const ICON = html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${MARK}</svg>`.text;
const brand = html`<a class="brand" href="/admin"><svg class="logo" viewBox="0 0 32 32" aria-hidden="true">${MARK}</svg>popdesk</a>`;

const links = (here: string) =>
  Object.entries(PARTS).map(
    ([path, name]) => html`<a href="${path}"${path === here ? html` aria-current="page"` : null}>${name}</a>`,
  );

/** `here` is one of `PARTS`, for an owner who is signed in. */
function page(title: string, content: Markup, status = 200, here?: string): Response {
  const document = html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} - popdesk server</title>
<meta name="color-scheme" content="light dark">
<link rel="icon" href="/admin/icon.svg" type="image/svg+xml">
${FONTS.map((font) => html`<link rel="preload" href="${font.file}" as="font" type="font/woff2" crossorigin>
`)}<link rel="stylesheet" href="/admin/style.css">
</head>
<body>
<div class="frame">
<header class="top">
${brand}
${here ? html`<nav aria-label="Pages">${links(here)}</nav>
<div class="actions"><form method="post" action="/admin/sign-out"><button class="button button-quiet">Sign out</button></form><a class="button" href="${here}">Refresh</a></div>` : null}
</header>
${content}
<footer>
${brand}
${here ? html`<nav aria-label="Footer">${links(here)}</nav>` : null}
<p>This page has one cookie, which keeps you signed in, and no trackers.</p>
</footer>
</div>
</body>
</html>`;
  return new Response(document.text, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      "Referrer-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
    },
  });
}

const small = (title: string, content: Markup) =>
  html`<main class="gate"><section><div class="card"><p class="tag">Your server</p><h1>${title}</h1>${content}</div></section></main>`;

const problem = (text: string) =>
  small("That didn't work", html`<p>${text}</p><p><a class="button button-quiet" href="/admin">Back</a></p>`);

const SET_UP = "Set up your server";

const nameField = (name: string) =>
  html`<label>Name of your server<input name="name" maxlength="${MAX_NAME}" value="${name}" required></label>`;

const newPasswordFields = html`<label>Choose a password<input type="password" name="password" minlength="${MIN_PASSWORD}" maxlength="${MAX_PASSWORD}" autocomplete="new-password" required></label>
<label>The same password again<input type="password" name="again" maxlength="${MAX_PASSWORD}" autocomplete="new-password" required></label>`;

/** Lets password managers save the password under a name. */
const userName = html`<input type="text" name="username" value="owner" autocomplete="username" hidden>`;

const complaint = (text?: string) => (text ? html`<p class="wrong" role="alert">${text}</p>` : null);

const setUpForm = (name: string, wrong?: string) =>
  small(
    SET_UP,
    html`<form method="post" action="/admin/setup">
${userName}
${nameField(name)}
${newPasswordFields}
${complaint(wrong)}
<button class="button">Finish setup</button>
</form>
<p class="note">PCs can use your server as soon as you finish. The password opens this page, and has at least ${MIN_PASSWORD} characters.</p>`,
  );

const taken = small(
  "Already set up",
  html`<p>Someone just finished the setup of this server. If that wasn't you, delete the server at Cloudflare and deploy it again.</p>
<p><a class="button button-quiet" href="/admin">Sign in</a></p>`,
);

const signInForm = (hasPassword: boolean, wrong?: string) =>
  small(
    "Sign in",
    html`<form method="post" action="/admin/sign-in">
${userName}
<label>${hasPassword ? "Password" : "Owner key"}<input type="password" name="password" autocomplete="current-password" required autofocus></label>
${complaint(wrong)}
<button class="button">Sign in</button>
</form>
<details><summary>Forgot it?</summary><p class="note">Open your Worker at <a href="https://dash.cloudflare.com/?to=/:account/workers-and-pages" rel="noreferrer">Cloudflare</a>, and add a secret called <code>ADMIN_KEY</code> in its settings, with at least ${MIN_KEY_LENGTH} characters. Sign in with that, choose a new password under This server, and delete the secret again.</p></details>`,
  );

const nameForm = (name: string) =>
  small(
    "Name your server",
    html`<p>It lets PCs in as soon as it has a name.</p>
<form method="post" action="/admin/server">
${nameField(name)}
<button class="button">Save</button>
</form>`,
  );

async function overview(records: Records, env: Env, request: Request, url: URL, serverName: string): Promise<Markup> {
  const now = Date.now();
  const offset = offsetOf(request.cf?.timezone, now);
  const today = Math.floor((now + offset) / DAY);
  const at = Math.max(1, Math.min(10_000, Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1));
  const [{ rows, total, online }, calls, days, { serverKey, relay }, relayed] = await Promise.all([
    records.devices(at),
    records.latestCalls(CALLS_SHOWN),
    records.days((today - DAYS_SHOWN + 1) * DAY - offset, offset),
    settingsOf(env),
    records.relayedToday(),
  ]);
  const devices = await Promise.all(rows.map((row) => check(row, env, records)));
  // The database can miss that a PC went away, so what was just checked wins.
  const shown = devices.filter((device) => device.online).length;
  const onlineNow = total <= DEVICES_PER_PAGE ? shown : Math.max(shown, online);

  const list = Array.from({ length: DAYS_SHOWN }, (_, i) => {
    const day = today - DAYS_SHOWN + 1 + i;
    return { day, ...(days.get(day) ?? { calls: 0, seconds: 0 }) };
  });
  const week = list.slice(-7);
  const sum = (part: "calls" | "seconds") => week.reduce((all, day) => all + day[part], 0);
  const latest = calls[0];
  const name = (id: string, given: string | null) => given || digits(id);

  const overview = html`<section class="numbers">
<h1>${serverName}. <span>${total ? `${onlineNow} of ${total} ${total === 1 ? "PC" : "PCs"} online.` : "No PCs yet."}</span></h1>
<div class="tiles">
${tile("Online now", String(onlineNow), `of ${total} ${total === 1 ? "device" : "devices"}`)}
${latest ? tile("Last call", length(latest.seconds), `${isOn(latest, now) ? "Still going" : ago(endOf(latest), now)}, ${name(latest.caller, latest.caller_name)} to ${name(latest.callee, latest.callee_name)}`) : tile("Last call", "None", "No calls yet")}
${tile("Calls", String(sum("calls")), "in the last 7 days")}
${tile("Time in calls", length(sum("seconds")), "in the last 7 days")}
</div>
</section>`;
  const parts: Record<string, Markup | null> = {
    "/admin": overview,
    // Without calls, the bars would only be an empty box.
    chart: latest ? chart(list) : null,
    "/admin/devices": html`<section>
<h2>Devices. <span>PCs that use this server, and how long they were in calls.</span></h2>
${total ? deviceTable(devices, calls, now) : html`<p class="empty"><strong>No PC has connected yet.</strong> Is popdesk already open? Close it and open it again, and the PC shows up here.${onAnotherServer(url)}</p>`}
${total > DEVICES_PER_PAGE ? pages(at, Math.ceil(total / DEVICES_PER_PAGE)) : null}
</section>`,
    "/admin/calls": html`<section>
<h2>Latest calls. <span>The newest is on top.</span></h2>
${calls.length ? callTable(calls, now, name) : html`<p class="empty"><strong>No calls yet.</strong> They show up when one of the two PCs has app version 0.1.4b or newer.</p>`}
</section>`,
    "/admin/server": html`<section>
<h2>This server. <span>Its name, and who can use it.</span></h2>
<dl>
<div><dt>Name</dt><dd><form class="inline" method="post" action="/admin/server"><input name="name" aria-label="Server name" maxlength="${MAX_NAME}" value="${serverName}" required><button class="button button-quiet">Save</button></form></dd></div>
<div><dt>Type this in the app</dt><dd>${accountOf(url) || url.host}</dd></div>
<div><dt>Password</dt><dd><details><summary>Change</summary><form class="fields" method="post" action="/admin/password">${userName}${newPasswordFields}<button class="button button-quiet">Save the new password</button></form></details></dd></div>
<div><dt>Lock</dt><dd>${lock(serverKey, env.SERVER_KEY !== undefined)}</dd></div>
<div><dt>Relay</dt><dd>${relayRow(relay !== undefined, env.TURN_KEY_ID !== undefined, relayed / messagesPerDay(env))}</dd></div>
</dl>
<p class="note">This page knows each PC's ID, its app version, when it was online, and when and how long it was in calls. It never sees names of people, codes, screens or files. Calls are deleted after 90 days.</p>
</section>`,
  };
  const only = url.pathname === "/admin" ? undefined : parts[url.pathname];
  return html`<main>
${only ?? Object.values(parts)}
</main>`;
}

const onAnotherServer = (url: URL) =>
  html` If it uses another server, open Settings in the app and enter <strong>${accountOf(url) || url.host}</strong> under Server.`;

const press = (action: string, text: string) =>
  html`<form method="post" action="/admin/${action}"><button class="button button-quiet">${text}</button></form>`;

/** What was set at Cloudflare can only be changed there. */
function lock(serverKey: string | undefined, isFromCloudflare: boolean): Markup {
  if (isFromCloudflare) return html`On. The key is a secret of your Worker at Cloudflare.`;
  if (!serverKey) {
    return html`<div class="choice"><p>Off. Anyone who knows the address can live here.</p>${press("lock", "Lock it")}</div>`;
  }
  return html`<div class="choice"><p>On. PCs that live here need this key:<br><code class="key">${serverKey}</code></p>${press("lock", "New key")}${press("unlock", "Unlock")}</div>
<p class="note">Type it in the app under Settings, on your own PC too. Everyone else can only visit, to call a PC that lives here.</p>`;
}

/** `used` is the part of today's built-in relay that's gone, from 0 to 1. */
function relayRow(hasTurn: boolean, isFromCloudflare: boolean, used: number): Markup {
  if (hasTurn) {
    return isFromCloudflare
      ? html`On, with your TURN key. It's a secret of your Worker at Cloudflare.`
      : html`<div class="choice"><p>On, with your TURN key. It's used when two PCs can't connect directly.</p>${press("no-relay", "Remove the key")}</div>`;
  }
  const state =
    used >= 1
      ? html`Used up for today. It starts again at midnight UTC.`
      : html`On. It's used when two PCs can't connect directly. ${Math.floor(used * 100)}% of today's free amount is used.`;
  return html`<p>${state}</p>
<details><summary>Need more?</summary>
<form class="fields" method="post" action="/admin/relay">
<p class="note">You only need this if the free amount isn't enough. Open <a href="https://dash.cloudflare.com/?to=/:account/realtime/turn" target="_blank" rel="noreferrer">TURN at Cloudflare</a>, make a key there and copy both of its values. The first 1,000 GB are free, then it's $0.05 per GB.</p>
<label>ID<input name="relay-id" autocomplete="off" required></label>
<label>Secret (API token)<input type="password" name="relay-token" autocomplete="off" required></label>
<button class="button button-quiet">Use this key</button>
</form></details>`;
}

const tile = (label: string, value: string, note: string) =>
  html`<div class="tile"><h2>${label}</h2><p class="value">${value}</p><p>${note}</p></div>`;

type Device = DeviceRow & { online: boolean };

/** Asks the device's own object, because a PC that loses its power doesn't say goodbye. */
async function check(row: DeviceRow, env: Env, records: Records): Promise<Device> {
  const { online, heard } = await env.DEVICES.getByName(row.id).presence();
  if (!online) await records.left(row.id, heard ?? 0);
  return { ...row, online, last_seen: Math.max(row.last_seen, heard ?? 0) };
}

function deviceTable(devices: Device[], calls: CallRow[], now: number): Markup {
  return html`<div class="scroll"><table>
<thead><tr><th>Device</th><th>Status</th><th>Last call</th><th class="number">Calls, 30 days</th><th class="number">Time, 30 days</th><th>App</th><th><span class="hidden">Change</span></th></tr></thead>
<tbody>${devices.map((device) => {
    const last = calls.find((call) => call.caller === device.id || call.callee === device.id);
    return html`<tr>
<td><strong>${device.name || digits(device.id)}</strong>${device.name ? html`<small>${digits(device.id)}</small>` : null}</td>
<td>${device.online ? html`<span class="on">Online</span>` : html`<span class="off">Offline</span><small>${ago(device.last_seen, now)}</small>`}</td>
<td>${last ? html`${length(last.seconds)}<small>${isOn(last, now) ? "Now" : ago(endOf(last), now)}</small>` : "–"}</td>
<td class="number">${device.calls}</td>
<td class="number">${device.seconds ? length(device.seconds) : "–"}</td>
<td>${device.version ? device.version.replace(/^(\d+\.\d+\.\d+[a-z]?)\.(\d+)$/, "$1 build $2") : "104 or older"}</td>
<td><details><summary>Change</summary>
<form class="inline" method="post" action="/admin/rename"><input type="hidden" name="id" value="${device.id}"><input name="name" aria-label="Name for ${digits(device.id)}" placeholder="Name, such as Mom's PC" maxlength="${MAX_NAME}" value="${device.name}"><button class="button button-quiet">Save</button></form>
<form method="post" action="/admin/forget"><input type="hidden" name="id" value="${device.id}"><button class="button button-quiet button-danger">Forget it and its calls</button></form>
</details></td>
</tr>`;
  })}</tbody>
</table></div>`;
}

function callTable(calls: CallRow[], now: number, name: (id: string, given: string | null) => string): Markup {
  return html`<div class="scroll"><table>
<thead><tr><th>From</th><th>To</th><th>Length</th><th>Way</th><th class="number">Delay</th></tr></thead>
<tbody>${calls.map(
    (call) => html`<tr>
<td>${name(call.caller, call.caller_name)}</td>
<td>${name(call.callee, call.callee_name)}</td>
<td>${length(call.seconds)}<small>${isOn(call, now) ? html`<span class="on">Now</span>` : ago(endOf(call), now)}</small></td>
<td>${call.relayed ? "Relay" : "Direct"}</td>
<td class="number">${call.ping === null ? "–" : `${call.ping} ms`}</td>
</tr>`,
  )}</tbody>
</table></div>`;
}

interface DaySum {
  day: number;
  calls: number;
  seconds: number;
}

/** Minutes for each day. Heights are classes, because the page allows no inline styles. */
function chart(days: DaySum[]): Markup {
  const most = Math.max(...days.map((day) => day.seconds));
  const label = ({ day }: DaySum, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }).format(day * DAY);
  const count = (calls: number) => `${calls} ${calls === 1 ? "call" : "calls"}`;
  return html`<section>
<h2>Time in calls. <span>Each day of the last two weeks.</span></h2>
<div class="plate"><ol class="chart">${days.map((day) => {
    const height = most ? Math.ceil((day.seconds / most) * 100) : 0;
    const text = `${label(day, { weekday: "short", day: "numeric", month: "short" })}: ${length(day.seconds)}, ${count(day.calls)}`;
    return html`<li tabindex="0" aria-label="${text}"><span class="tip" aria-hidden="true">${text}</span><span class="plot" aria-hidden="true">${most && day.seconds === most ? html`<b>${length(day.seconds)}</b>` : null}<i class="h${height}"></i></span><span class="day" aria-hidden="true">${label(day, { day: "numeric" })}</span></li>`;
  })}</ol></div>
<details class="as-table"><summary>Show as a table</summary><div class="scroll"><table><thead><tr><th>Day</th><th class="number">Calls</th><th class="number">Time</th></tr></thead><tbody>${[...days].reverse().map((day) => html`<tr><td>${label(day, { weekday: "short", day: "numeric", month: "short" })}</td><td class="number">${day.calls}</td><td class="number">${length(day.seconds)}</td></tr>`)}</tbody></table></div></details>
</section>`;
}

const pages = (at: number, last: number) =>
  html`<p class="pages">${at > 1 ? html`<a href="/admin/devices?page=${at - 1}">Newer</a> ` : null}Page ${at} of ${last}${at < last ? html` <a href="/admin/devices?page=${at + 1}">Older</a>` : null}</p>`;

const digits = (id: string) => id.replace(/(\d{3})(?=\d)/g, "$1 ");

const isOn = (call: CallRow, now: number) => call.ended === null && now - call.updated < CALL_IS_ON_FOR;
const endOf = (call: CallRow) => call.ended ?? call.updated;

/** Never rounds up, so nobody sees a minute that didn't happen. */
export function length(seconds: number): string {
  const [hours, minutes, rest] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  if (hours) return `${hours} h ${minutes} min`;
  if (minutes) return rest ? `${minutes} min ${rest} s` : `${minutes} min`;
  return `${rest} s`;
}

function ago(then: number, now: number): string {
  const minutes = Math.floor((now - then) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  const days = Math.floor(minutes / (24 * 60));
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

/** Where the owner is, midnight comes this much earlier than in UTC. */
function offsetOf(timeZone: unknown, now: number): number {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: String(timeZone), timeZoneName: "longOffset" });
    const name = parts.formatToParts(now).find((part) => part.type === "timeZoneName")?.value ?? "";
    const [, sign, hours, minutes] = name.match(/([+-])(\d\d):(\d\d)/) ?? [];
    return hours ? (sign === "-" ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) * 60_000 : 0;
  } catch {
    return 0;
  }
}

/** What people type in the app: usually just the name of the Cloudflare account. */
const accountOf = (url: URL) => url.host.match(/^popdesk-signal\.([^.]+)\.workers\.dev$/)?.[1] ?? "";
