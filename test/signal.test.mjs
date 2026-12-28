import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import http from "node:http";
import { before, test } from "node:test";
import * as worker from "../testing/worker.mjs";

const PORT = 8799;
const LOCKED = PORT + 1;
const SMALL = PORT + 2;
const WEBSITE = "https://popdesk.test";
const SERVER_KEY = "the owner's key";
const { enter, secret } = worker;
const connect = (id, { port = PORT, ...options } = {}) => worker.connect(port, id, options);

before(() =>
  Promise.all([
    worker.start(PORT),
    worker.start(LOCKED, `WEBSITE:${WEBSITE}`, `SERVER_KEY:${SERVER_KEY}`),
    worker.start(SMALL, "RELAY_MESSAGES_PER_DAY:3"),
  ]),
);

/** Attempts an upgrade by hand, which exposes the HTTP status and the raw socket. */
function upgrade(id, key) {
  return new Promise((resolve, reject) => {
    const request = http.get({
      host: "127.0.0.1",
      port: PORT,
      path: `/ws?id=${id}`,
      headers: {
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
        ...(key && { Authorization: `Bearer ${key}` }),
      },
    });
    request.on("response", (r) => (r.resume(), resolve({ status: r.statusCode })));
    request.on("upgrade", (r, socket) => resolve({ status: r.statusCode, socket }));
    request.on("error", reject);
  });
}

async function upgradeStatus(id, key) {
  const { status, socket } = await upgrade(id, key);
  socket?.destroy();
  return status;
}

async function rawConnect(id) {
  const { status, socket } = await upgrade(id, secret(id));
  assert.equal(status, 101);
  return socket;
}

test("passes messages both ways and reports the real sender", async () => {
  const [a, b] = await Promise.all([connect("100000001"), connect("100000002")]);
  a.send({ t: "send", to: "100000002", from: "999999999", data: { hello: "é" } });
  assert.deepEqual(await b.next(), { t: "message", from: "100000001", data: { hello: "é" } });
  b.send({ t: "send", to: "100000001", data: [1, 2] });
  assert.deepEqual(await a.next(), { t: "message", from: "100000002", data: [1, 2] });
  a.ws.close();
  b.ws.close();
});

test("messages sent back to back arrive in order", async () => {
  const [a, b] = await Promise.all([connect("100000021"), connect("100000022")]);
  const sent = Array.from({ length: 30 }, (_, n) => n);
  for (const n of sent) a.send({ t: "send", to: "100000022", data: { n, pad: "x".repeat(n % 5 ? 300 : 6000) } });
  const got = [];
  for (const _ of sent) got.push((await b.next()).data.n);
  assert.deepEqual(got, sent);
  a.ws.close();
  b.ws.close();
});

test("says when the other device is offline", async () => {
  const a = await connect("100000003");
  a.send({ t: "send", to: "199999999", data: 1 });
  assert.deepEqual(await a.next(), { t: "offline", id: "199999999" });
  a.ws.close();
});

test("an ID can't be taken over with a different secret", async () => {
  const a = await connect("100000004");
  assert.equal(await upgradeStatus("100000004", secret("thief")), 409);
  assert.equal(await upgradeStatus("100000004", "short"), 401);
  assert.equal(await upgradeStatus("100000004"), 401);
  assert.equal(await upgradeStatus("12", secret("x")), 400);
  a.send({ t: "ice" });
  assert.equal((await a.next()).t, "ice", "the owner stays connected");
  a.ws.close();
});

test("a device that reconnects replaces its old connection", async () => {
  // Reads the close frame off the wire. Node's own "close" event also waits for
  // the TCP connection to end, which takes the local dev server 10 seconds.
  const old = await rawConnect("100000005");
  const closeFrame = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("not closed within 2 s")), 2000);
    old.once("data", (frame) => (clearTimeout(timer), resolve(frame)));
  });
  const fresh = await connect("100000005");
  const frame = await closeFrame;
  assert.equal(frame[0], 0x88, "a close frame");
  assert.equal(frame.readUInt16BE(2), 4000);
  old.destroy();
  const other = await connect("100000006");
  other.send({ t: "send", to: "100000005", data: "hi" });
  assert.equal((await fresh.next()).data, "hi");
  fresh.ws.close();
  other.ws.close();
});

test("offers only direct connections to apps that don't know rooms", async () => {
  const a = await connect("100000007");
  a.send({ t: "ice" });
  assert.deepEqual(await a.next(), {
    t: "ice",
    servers: [{ urls: ["stun:stun.cloudflare.com:3478"] }],
    relay: false,
  });
  a.ws.close();
});

const roomFor = async (device) => {
  device.send({ t: "ice", room: true });
  return (await device.next()).room;
};
const closing = (ws) => new Promise((resolve) => ws.addEventListener("close", ({ code }) => resolve(code)));
const bytes = (...numbers) => new Uint8Array(numbers);

test("relays packets between two PCs, without a TURN key", async () => {
  const device = await connect("100000071");
  device.send({ t: "ice", room: true });
  const answer = await device.next();
  assert.equal(answer.relay, true);
  assert.match(answer.room, /^[0-9a-f]{32}$/);
  assert.notEqual(await roomFor(device), answer.room, "every call gets its own");

  const viewer = await enter(PORT, answer.room, "viewer");
  viewer.ws.send(bytes(0)); // Nobody is there yet, so it's gone.
  const host = await enter(PORT, answer.room, "host");
  for (let i = 1; i <= 50; i++) viewer.ws.send(bytes(i, 255));
  for (let i = 1; i <= 50; i++) assert.deepEqual(new Uint8Array(await host.nextRaw()), bytes(i, 255));
  host.ws.send(new Uint8Array(64 * 1024).fill(7));
  assert.equal((await viewer.nextRaw()).byteLength, 64 * 1024);

  // A PC that lost its connection comes back, and takes the place of the old one.
  const old = closing(host.ws);
  const again = await enter(PORT, answer.room, "host");
  assert.equal(await old, 4000);
  viewer.ws.send(bytes(9));
  assert.deepEqual(new Uint8Array(await again.nextRaw()), bytes(9));
  for (const { ws } of [viewer, again, device]) ws.close();
});

test("only lets PCs into rooms that were opened for them", async () => {
  await assert.rejects(enter(PORT, "0".repeat(32), "viewer"));
  await assert.rejects(enter(PORT, "x", "viewer"));
  const device = await connect("100000072");
  const room = await roomFor(device);
  await assert.rejects(enter(PORT, room, "someone"));
  device.ws.close();

  const stranger = await connect("100000073", { port: LOCKED, visit: true });
  assert.equal(await roomFor(stranger), undefined, "a locked server's relay is for its own PCs");
  stranger.ws.close();
  const own = await connect("100000074", { port: LOCKED, serverKey: SERVER_KEY });
  assert.ok(await roomFor(own));
  own.ws.close();
});

test("stops PCs that flood the relay", async () => {
  const device = await connect("100000075");
  const room = await roomFor(device);
  for (const flood of [
    (ws) => ws.send("text"),
    (ws) => ws.send(new Uint8Array(64 * 1024 + 1)),
    (ws) => {
      for (let i = 0; i < 1000; i++) ws.send(bytes(1));
    },
  ]) {
    const { ws } = await enter(PORT, room, "viewer");
    const closed = closing(ws);
    flood(ws);
    assert.equal(await closed, 1008);
  }
  device.ws.close();
});

test("the relay stops for the day before the free plan runs out", async () => {
  const device = await connect("100000076", { port: SMALL });
  const room = await roomFor(device);
  const [viewer, host] = [await enter(SMALL, room, "viewer"), await enter(SMALL, room, "host")];
  for (let i = 0; i < 3; i++) viewer.ws.send(bytes(i));
  for (let i = 0; i < 3; i++) await host.nextRaw();
  const told = closing(host.ws);
  viewer.ws.close();
  assert.equal(await told, 4001, "the app shows why");
  device.send({ t: "ice", room: true });
  assert.deepEqual(await device.next(), { t: "ice", servers: [{ urls: ["stun:stun.cloudflare.com:3478"] }], relay: false });
  device.send({ t: "send", to: "199999999", data: 1 });
  assert.equal((await device.next()).t, "offline", "calls still work");
  device.ws.close();
  const page = await fetch(`http://127.0.0.1:${SMALL}/admin/server`, { headers: { Cookie: await worker.signIn(SMALL) } });
  assert.match(await page.text(), /Used up for today/);
});

test("rejects bad messages, answers keepalives, and limits floods", async () => {
  const a = await connect("100000008");
  a.ws.send("ping");
  assert.equal(await a.nextRaw(), "pong");
  for (const bad of ["{", "null", '{"t":"send","to":"1"}', '{"t":"send","to":"100000008","data":1}']) {
    a.ws.send(bad);
    assert.deepEqual(await a.next(), { t: "error", code: "bad_message" }, bad);
  }
  for (let i = 0; i < 80; i++) a.ws.send("{");
  const codes = [];
  for (let i = 0; i < 80; i++) codes.push((await a.next()).code);
  assert.ok(codes.includes("rate_limited"));
  a.ws.close();
});

const scrambled = (text) => createHash("sha256").update(text).digest("hex");

test("a username leads to its owner, but only with the key", async () => {
  const [owner, other] = await Promise.all([connect("100000031"), connect("100000032", { visit: true })]);
  const ask = async (pc, message) => (pc.send(message), pc.next());
  const [name, key, wrong] = ["friend", "key", "wrong"].map(scrambled);

  assert.deepEqual(await ask(other, { t: "find", name, key }), { t: "unknown", name });
  assert.deepEqual(await ask(owner, { t: "claim", name, key, data: "sealed" }), { t: "claimed", name });
  assert.deepEqual(await ask(other, { t: "find", name, key }), { t: "found", name, data: "sealed" });
  assert.deepEqual(await ask(other, { t: "find", name, key: wrong }), { t: "unknown", name });
  assert.deepEqual(await ask(other, { t: "claim", name, key, data: "x" }), { t: "taken", name });
  await ask(other, { t: "release", name });
  assert.equal((await ask(other, { t: "find", name, key })).t, "found", "only the owner can give it up");

  // A new key shuts out everyone who has the old one.
  await ask(owner, { t: "claim", name, key: wrong, data: "sealed again" });
  assert.equal((await ask(other, { t: "find", name, key })).t, "unknown");
  assert.equal((await ask(other, { t: "find", name, key: wrong })).data, "sealed again");

  // Taking another name frees the first one.
  const second = scrambled("second");
  await ask(owner, { t: "claim", name: second, key, data: "sealed" });
  assert.equal((await ask(other, { t: "claim", name, key, data: "mine now" })).t, "claimed");

  for (const bad of [{ t: "find", name: "friend", key }, { t: "find", name }, { t: "claim", name, key }, { t: "claim", name, key, data: "x".repeat(1025) }]) {
    assert.deepEqual(await ask(other, bad), { t: "error", code: "bad_message" });
  }
  owner.ws.close();
  other.ws.close();
});

test("a locked server only lets strangers visit", async () => {
  const port = LOCKED;
  await assert.rejects(connect("100000041", { port }), "no key");
  await assert.rejects(connect("100000041", { port, serverKey: "wrong" }), "wrong key");
  const resident = await connect("100000041", { port, serverKey: SERVER_KEY });
  const [guest, stranger] = await Promise.all(
    ["100000042", "100000043"].map((id) => connect(id, { port, visit: true })),
  );
  guest.send({ t: "send", to: "100000041", data: "may I?" });
  assert.equal((await resident.next()).data, "may I?");
  resident.send({ t: "send", to: "100000042", data: "yes" });
  assert.equal((await guest.next()).data, "yes");
  guest.send({ t: "send", to: "100000043", data: "psst" });
  assert.deepEqual(await guest.next(), { t: "offline", id: "100000043" }, "not for strangers only");
  for (const { ws } of [resident, guest, stranger]) ws.close();
});

test("says that it's running when there is no website", async () => {
  const response = await fetch(`http://127.0.0.1:${PORT}/`);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /running/);
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/other`)).status, 404);
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/ws?id=100000009`)).status, 426);
});

test("sends visitors to the website, and never anywhere else", async () => {
  const visit = (page, method = "GET") =>
    fetch(`http://127.0.0.1:${PORT + 1}${page}`, { method, redirect: "manual" });
  for (const page of ["/", "/download", "/builds/a.exe?b=c", "//evil.test/x"]) {
    const response = await visit(page);
    assert.equal(response.status, 302, page);
    assert.equal(response.headers.get("location"), `${WEBSITE}${page}`);
  }
  assert.equal((await visit("/", "POST")).status, 405);
  assert.equal((await visit("/health")).status, 200);
});
