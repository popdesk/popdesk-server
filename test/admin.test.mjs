import assert from "node:assert/strict";
import { before, test } from "node:test";
import { connect, PASSWORD, post, signIn, start, startEmpty } from "../testing/worker.mjs";

const PORT = 8810;
const NEW = PORT + 1;
const FORGOTTEN = PORT + 2;
const LOCKABLE = PORT + 3;
const OWNER_KEY = "only-the-owner-knows-this";
const [MINE, FRIEND, OTHER] = ["200000001", "200000002", "200000003"];

before(() => Promise.all([start(PORT), startEmpty(NEW), startEmpty(FORGOTTEN, `ADMIN_KEY:${OWNER_KEY}`), start(LOCKABLE)]));

const open = (port, cookie, path = "/admin") =>
  fetch(`http://127.0.0.1:${port}${path}`, { redirect: "manual", headers: cookie ? { Cookie: cookie } : {} });

/** The page's text without its tags, once it says what's expected. */
async function text(cookie, expected) {
  let page = "";
  for (let i = 0; i < 40; i++) {
    page = (await (await open(PORT, cookie)).text()).replace(/<[^>]+>/g, "|").replace(/\|[|\s]*/g, "|");
    if (expected.test(page)) return page;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`${expected} isn't in ${page}`);
}

test("a new server lets nobody in until its owner has set it up", async () => {
  const id = "200000010";
  await assert.rejects(connect(NEW, id));
  await assert.rejects(connect(NEW, id, { visit: true }));
  assert.equal((await open(NEW, null, "/")).headers.get("location"), `http://127.0.0.1:${NEW}/admin`);

  assert.match(await (await open(NEW)).text(), /Choose a password/);
  const good = { name: "My server", password: "correct horse", again: "correct horse" };
  // Nothing else works yet, and another website can't do it for them.
  for (const action of ["sign-in", "server", "lock", "password"]) assert.equal((await post(NEW, action, good)).status, 403, action);
  assert.equal((await post(NEW, "setup", good, null, "https://evil.test")).status, 403);
  for (const [wrong, says] of [
    [{ name: "  " }, /Give your server a name/],
    [{ password: "short", again: "short" }, /at least 10 characters/],
    [{ again: "correct house" }, /aren&#39;t the same/],
  ]) {
    const answer = await post(NEW, "setup", { ...good, ...wrong });
    assert.equal(answer.status, 400);
    assert.match(await answer.text(), says);
  }
  await assert.rejects(connect(NEW, id));

  // Of several at the same moment, only one gets it.
  const people = Array.from({ length: 6 }, (_, i) => ({ name: `Server ${i}`, password: `password of ${i}`, again: `password of ${i}` }));
  const answers = await Promise.all(people.map((person) => post(NEW, "setup", person)));
  const winners = people.filter((_, i) => answers[i].status === 303);
  assert.equal(winners.length, 1, answers.map((answer) => answer.status).join());
  for (const person of people) assert.equal((await signIn(NEW, person.password)) !== undefined, person === winners[0]);
  const [{ name }] = winners;
  assert.ok((await (await open(NEW, await signIn(NEW, winners[0].password))).text()).includes(name));
  // Pressing the button twice is fine.
  assert.equal((await post(NEW, "setup", winners[0])).status, 303);
  (await connect(NEW, id)).ws.close();
  assert.match(await (await open(NEW, null, "/")).text(), /is running/);

  // From then on, the setup page is gone.
  assert.equal((await post(NEW, "setup", good)).status, 403);
  assert.doesNotMatch(await (await open(NEW)).text(), /Choose a password/);
});

test("an owner who forgot the password gets back in through Cloudflare", async () => {
  // The secret alone is enough to be the owner, so there's no setup page for strangers.
  assert.doesNotMatch(await (await open(FORGOTTEN)).text(), /Choose a password/);
  assert.equal((await post(FORGOTTEN, "setup", { name: "x", password: PASSWORD, again: PASSWORD })).status, 403);
  assert.equal(await signIn(FORGOTTEN, "not the owner key at all"), undefined);

  const cookie = await signIn(FORGOTTEN, OWNER_KEY);
  assert.match(await (await open(FORGOTTEN, cookie)).text(), /Name your server/);
  await post(FORGOTTEN, "server", { name: "Back again" }, cookie);
  assert.match(await (await open(FORGOTTEN, cookie)).text(), /Back again/);
  assert.equal((await post(FORGOTTEN, "password", { password: PASSWORD, again: "other" }, cookie)).status, 400);
  const changed = await post(FORGOTTEN, "password", { password: PASSWORD, again: PASSWORD }, cookie);
  assert.equal(changed.status, 303);
  // Every other browser is signed out, and the new password works.
  assert.doesNotMatch(await (await open(FORGOTTEN, cookie)).text(), /Back again/);
  assert.match(await (await open(FORGOTTEN, changed.headers.get("set-cookie").split(";")[0])).text(), /Back again/);
  assert.match(await (await open(FORGOTTEN, await signIn(FORGOTTEN))).text(), /Back again/);
});

test("the owner locks and unlocks the server with a button", async () => {
  const cookie = await signIn(LOCKABLE);
  const key = async () => (await (await open(LOCKABLE, cookie, "/admin/server")).text()).match(/class="key">([^<]+)</)?.[1];
  assert.equal(await key(), undefined);
  (await connect(LOCKABLE, "200000040")).ws.close();
  assert.equal((await post(LOCKABLE, "lock", {})).status, 403, "not for strangers");

  await post(LOCKABLE, "lock", {}, cookie);
  const first = await key();
  assert.match(first, /^([a-z2-9]{5}-){3}[a-z2-9]{5}$/);
  await assert.rejects(connect(LOCKABLE, "200000041"));
  await assert.rejects(connect(LOCKABLE, "200000041", { serverKey: "wrong" }));
  (await connect(LOCKABLE, "200000041", { serverKey: first })).ws.close();
  (await connect(LOCKABLE, "200000042", { visit: true })).ws.close();

  await post(LOCKABLE, "lock", {}, cookie);
  assert.notEqual(await key(), first);
  await assert.rejects(connect(LOCKABLE, "200000041", { serverKey: first }));
  await post(LOCKABLE, "unlock", {}, cookie);
  (await connect(LOCKABLE, "200000043")).ws.close();
});

test("a TURN key is only used when Cloudflare knows it", async () => {
  const cookie = await signIn(LOCKABLE);
  for (const relay of [{}, { "relay-id": "x" }, { "relay-id": "0".repeat(32), "relay-token": "made-up" }]) {
    assert.equal((await post(LOCKABLE, "relay", relay, cookie)).status, 400);
  }
  assert.match(await (await open(LOCKABLE, cookie, "/admin/server")).text(), /On\. It's used when two PCs can't connect directly\. 0% of today's free amount/);
});

test("nobody can keep guessing the password", async () => {
  const codes = [];
  for (let i = 0; i < 24; i++) codes.push((await post(LOCKABLE, "sign-in", { password: `guess ${i}` })).status);
  assert.deepEqual([codes[0], codes[19], codes[20], codes[23]], [403, 403, 429, 429]);
  assert.equal(await signIn(LOCKABLE), undefined, "not even the right one, until the hour is over");
});

test("only the owner can sign in", async () => {
  const wrong = await post(PORT, "sign-in", { password: "something else entirely" });
  assert.equal(wrong.status, 403);
  assert.equal(wrong.headers.get("set-cookie"), null);

  const cookie = await signIn(PORT);
  assert.match(await (await open(PORT, cookie)).text(), /Test server/);
  const [name, value] = cookie.split("=");
  const later = `${name}=${Number(value.split(".")[0]) + 1000}.${value.split(".")[1]}`;
  for (const bad of [undefined, `${name}=`, `${name}=9999999999.${"0".repeat(64)}`, later]) {
    const page = await (await open(PORT, bad)).text();
    assert.match(page, /Sign in/);
    assert.doesNotMatch(page, /Test server/);
    assert.equal((await post(PORT, "rename", { id: MINE, name: "x" }, bad)).status, 403);
  }
  // Another website can't press buttons, even in the owner's own browser.
  assert.equal((await post(PORT, "server", { name: "Taken" }, cookie, "https://evil.test")).status, 403);
  assert.match(await (await open(PORT, cookie)).text(), /Test server/);
});

test("the cookie and the page are locked down", async () => {
  const cookie = (await post(PORT, "sign-in", { password: PASSWORD })).headers.get("set-cookie");
  for (const part of ["__Host-", "HttpOnly", "Secure", "SameSite=Strict", "Path=/"]) assert.ok(cookie.includes(part));
  const { headers } = await open(PORT, cookie.split(";")[0]);
  assert.match(headers.get("content-security-policy"), /default-src 'none'.*frame-ancestors 'none'/);
  assert.equal(headers.get("cache-control"), "no-store");
  assert.match((await post(PORT, "sign-out", {}, cookie.split(";")[0])).headers.get("set-cookie"), /Max-Age=0/);
});

test("shows devices and the real length of their calls", async () => {
  const cookie = await signIn(PORT);
  const mine = await connect(PORT, MINE, { version: "0.1.4b.105" });
  const friend = await connect(PORT, FRIEND);
  await text(cookie, /200 000 001\|Online\|.*0\.1\.4b build 105/s);
  assert.match(await text(cookie, /200 000 002/), /200 000 002\|Online\|.*104 or older/s);

  const call = { t: "call", number: 7, relayed: false, ping: 203 };
  mine.send({ ...call, with: FRIEND, called: true, seconds: 0 });
  assert.match(await text(cookie, /Still going/), /\|0 s\|Now\|Direct\|203 ms/);
  mine.send({ ...call, with: FRIEND, called: true, seconds: 754, over: true });
  // The other PC tells about the same call, a moment shorter.
  friend.send({ ...call, with: MINE, called: false, seconds: 753, over: true });
  const page = await text(cookie, /Last call\|12 min 34 s\|Just now, 200 000 001 to 200 000 002/);
  assert.match(page, /Calls\|1\|in the last 7 days\|Time in calls\|12 min 34 s/, "counted once");
  assert.match(page, /200 000 001\|200 000 002\|12 min 34 s\|Just now\|Direct\|203 ms/);

  friend.ws.close();
  await text(cookie, /200 000 002\|Offline\|Just now/);
  mine.ws.close();
});

test("each part of the page has its own address, and only the owner sees it", async () => {
  const cookie = await signIn(PORT);
  const parts = { "/admin": /in the last 7 days/, "/admin/devices": /Devices\. </, "/admin/calls": /Latest calls\. </, "/admin/server": /This server\. </ };
  for (const [path, own] of Object.entries(parts)) {
    const page = await (await open(PORT, cookie, path)).text();
    assert.ok(page.includes(`href="${path}" aria-current="page"`), path);
    // The first one shows all of them, and the others only themselves.
    for (const [other, text] of Object.entries(parts)) {
      assert.equal(text.test(page), path === "/admin" || other === path, `${other} on ${path}`);
    }
    assert.ok(own.test(page));
    const stranger = await (await open(PORT, null, path)).text();
    assert.match(stranger, /Password/);
    assert.doesNotMatch(stranger, /Test server|aria-current/);
  }
  assert.equal((await open(PORT, cookie, "/admin/nothing")).status, 404);
  assert.equal((await open(PORT, cookie, "/admin/constructor")).status, 404);
});

test("the page's fonts and icon are really there", async () => {
  const page = await (await open(PORT)).text();
  const files = [...page.matchAll(/<link [^>]*href="([^"]+)"/g)].map(([, file]) => file);
  assert.equal(files.length, 4);
  for (const file of files) assert.equal((await open(PORT, null, file)).status, 200, file);
});

test("a device can only report its own calls, and only ones that make sense", async () => {
  const cookie = await signIn(PORT);
  const device = await connect(PORT, OTHER);
  const good = { t: "call", with: MINE, number: 1, called: true, seconds: 5, relayed: true, ping: 9 };
  for (const wrong of [{ with: OTHER }, { with: "abc" }, { number: -1 }, { number: 1.5 }, { seconds: -5 }, { seconds: 1e9 }, { seconds: "5" }]) {
    device.send({ ...good, ...wrong });
    assert.deepEqual(await device.next(), { t: "error", code: "bad_message" });
  }
  device.send(good);
  assert.match(await text(cookie, /Relay/), /200 000 003\|200 000 001\|5 s\|Now\|Relay\|9 ms/);
  device.ws.close();
});

test("visitors aren't listed", async () => {
  const cookie = await signIn(PORT);
  const visitor = await connect(PORT, "200000020", { visit: true });
  visitor.send({ t: "call", with: MINE, number: 2, called: true, seconds: 60, relayed: false });
  visitor.send({ t: "ice" });
  assert.equal((await visitor.next()).t, "ice");
  await new Promise((r) => setTimeout(r, 300));
  assert.doesNotMatch(await text(cookie, /Devices/), /200 000 020/);
  visitor.ws.close();
});

test("devices can be named and forgotten, and names can't break the page", async () => {
  const cookie = await signIn(PORT);
  const id = "200000030";
  (await connect(PORT, id)).ws.close();
  await text(cookie, /200 000 030/);
  await post(PORT, "rename", { id, name: '<b>Mom\'s "PC"</b>' }, cookie);
  const page = await (await open(PORT, cookie)).text();
  assert.ok(page.includes("&lt;b&gt;Mom&#39;s &quot;PC&quot;&lt;/b&gt;"));
  assert.ok(!page.includes("<b>Mom"));
  await post(PORT, "forget", { id }, cookie);
  assert.doesNotMatch(await text(cookie, /Devices/), /200 000 030/);
  assert.equal((await post(PORT, "forget", { id: "1 OR 1=1" }, cookie)).status, 400);
});
