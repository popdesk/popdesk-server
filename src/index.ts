import { DurableObject } from "cloudflare:workers";
import { admin } from "./admin.ts";
import type { Owner } from "./owner.ts";
import { type CallReport, Records } from "./records.ts";
import { openRoom, ROOM, type Room, SIDES } from "./room.ts";
import { type IceServer, logIntoRelay, settingsOf } from "./settings.ts";

export { Owner } from "./owner.ts";
export { Room } from "./room.ts";

export interface Env {
  DEVICES: DurableObjectNamespace<Device>;
  NAMES: DurableObjectNamespace<Name>;
  OWNER: DurableObjectNamespace<Owner>;
  ROOMS: DurableObjectNamespace<Room>;
  /** What the admin page shows. */
  DB: D1Database;
  /** All optional secrets of the Worker. This one opens the admin page without the password. */
  ADMIN_KEY?: string;
  /** These win over what the owner set on the page. */
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
  SERVER_KEY?: string;
  /** How much the relay in `room.ts` passes on in a day, for owners with a paid plan. */
  RELAY_MESSAGES_PER_DAY?: string;
  /** Where people go who open this address in a browser, such as https://example.com */
  WEBSITE?: string;
}

/** Kept on the socket so it survives Durable Object hibernation. */
interface SocketState {
  id: string;
  visiting: boolean;
  tokens: number;
  refilledAt: number;
}

export const DEVICE_ID = /^[1-9]\d{8}$/;
/** Such as 0.1.4b.105, with the build at the end. */
const APP_VERSION = /^\d{1,5}\.\d{1,5}\.\d{1,5}[a-z]?(\.\d{1,5})?$/;
const MIN_SECRET_LENGTH = 32;
const MAX_MESSAGE_LENGTH = 64 * 1024;

// Each device may send bursts of messages (ICE candidates arrive in batches).
const BURST = 60;
const REFILL_PER_SECOND = 5;

/** The app says "ping" every 25 seconds. */
const SILENT_FOR_TOO_LONG = 70_000;
/** One a minute while a call lasts, and a few calls an hour. */
const CALL_REPORTS_PER_HOUR = 200;
const LONGEST_CALL_SECONDS = 31 * 24 * 3600;

// A relay costs real bandwidth, so this is limited more strictly.
const RELAYS_PER_HOUR = 20;

/** Usernames and their keys arrive scrambled, as SHA-256 or Argon2 output. */
const SCRAMBLED = /^[0-9a-f]{64}$/;
const MAX_NAME_DATA = 1024;
const CLAIMS_PER_HOUR = 10;
/**
 * Keys have 40 random bits, so guessing one at this speed takes centuries. A lower
 * limit would let anyone make a username unreachable with a few wrong tries.
 */
const WRONG_KEYS_PER_HOUR = 100_000;
/** The app renews its name whenever it starts. */
const KEEP_NAME_MS = 180 * 24 * 3_600_000;

const STUN_ONLY: IceServer[] = [{ urls: ["stun:stun.cloudflare.com:3478"] }];

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return Response.json({ ok: true });
    }
    if (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) {
      return admin(request, url, env);
    }
    if (url.pathname !== "/ws" && url.pathname !== "/relay") {
      return visit(request, url, env);
    }
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected a WebSocket", { status: 426 });
    }
    if (url.pathname === "/relay") {
      const room = url.searchParams.get("room") ?? "";
      if (!ROOM.test(room) || !SIDES.includes(url.searchParams.get("side") ?? "")) {
        return new Response("Invalid room", { status: 400 });
      }
      return env.ROOMS.getByName(room).fetch(request);
    }
    const id = url.searchParams.get("id") ?? "";
    if (!DEVICE_ID.test(id)) {
      return new Response("Invalid device ID", { status: 400 });
    }
    const { isSetUp, serverKey } = await settingsOf(env);
    if (!isSetUp) {
      return new Response("This server isn't set up yet", { status: 503 });
    }
    if (serverKey && !isVisit(url)) {
      const key = request.headers.get("popdesk-key") ?? "";
      // Compares hashes, so the time it takes says nothing about the key.
      if ((await sha256(key)) !== (await sha256(serverKey))) {
        return new Response("This server needs a key", { status: 403 });
      }
    }
    return env.DEVICES.getByName(id).fetch(request);
  },

  async scheduled(_event, env): Promise<void> {
    await new Records(env.DB).forgetOldCalls();
  },
} satisfies ExportedHandler<Env>;

/** Visitors only come to call a PC that lives here, or to look up a username. */
function isVisit(url: URL): boolean {
  return url.searchParams.get("visit") === "1";
}

async function visit(request: Request, url: URL, env: Env): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  if (env.WEBSITE) {
    // Only the path comes from the visitor, so this can't lead anywhere else.
    const target = new URL(env.WEBSITE);
    target.pathname = url.pathname;
    target.search = url.search;
    return Response.redirect(target.href, 302);
  }
  if (url.pathname !== "/") return new Response("Not found", { status: 404 });
  return (await settingsOf(env)).isSetUp
    ? new Response("This popdesk server is running.\n")
    : Response.redirect(new URL("/admin", url).href, 302);
}

/**
 * One instance per device ID. It holds that device's socket and passes messages
 * to other devices. Message bodies are opaque: the two PCs encrypt the
 * connection details with a key derived from the one-time code.
 */
export class Device extends DurableObject<Env> {
  /**
   * One stub per recipient. Calls on the same stub arrive in the order they were
   * made, but calls on separate stubs overtake each other, and the PCs can only
   * decrypt messages in order.
   */
  private peers = new Map<string, DurableObjectStub<Device>>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answers keepalives without waking a hibernated object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const id = url.searchParams.get("id")!;
    const secret = request.headers.get("Authorization")?.replace(/^Bearer /, "") ?? "";
    if (secret.length < MIN_SECRET_LENGTH) {
      return new Response("Missing device secret", { status: 401 });
    }

    // The first device to use an ID owns it. Only a hash of its secret is stored.
    const hash = await sha256(secret);
    const owner = await this.ctx.storage.get<string>("owner");
    if (owner === undefined) {
      await this.ctx.storage.put("owner", hash);
    } else if (owner !== hash) {
      return new Response("This ID belongs to another device", { status: 409 });
    }

    for (const old of this.ctx.getWebSockets()) {
      old.close(4000, "Replaced by a newer connection");
    }

    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      id,
      visiting: isVisit(url),
      tokens: BURST,
      refilledAt: Date.now(),
    } satisfies SocketState);
    if (!isVisit(url)) {
      const version = url.searchParams.get("version") ?? "";
      this.record((records) => records.arrived(id, APP_VERSION.test(version) ? version : ""));
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Notes something for the admin page. Calls go on when that fails. */
  private record(action: (records: Records) => Promise<void>): void {
    this.ctx.waitUntil(
      action(new Records(this.env.DB)).catch((error) => console.error("Couldn't note this", error)),
    );
  }

  /** For the admin page: whether this device can be called, and when it was last heard. */
  async presence(): Promise<{ online: boolean; heard: number | null }> {
    let heard: number | null = null;
    for (const ws of this.ctx.getWebSockets()) {
      const state = ws.deserializeAttachment() as SocketState;
      if (state.visiting || ws.readyState !== WebSocket.OPEN) continue;
      const ping = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
      heard = Math.max(heard ?? 0, ping, state.refilledAt);
    }
    // A PC that loses its power doesn't say goodbye.
    return { online: heard !== null && Date.now() - heard < SILENT_FOR_TOO_LONG, heard };
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== "string" || raw.length > MAX_MESSAGE_LENGTH) {
      return reply(ws, { t: "error", code: "bad_message" });
    }
    const state = ws.deserializeAttachment() as SocketState;
    if (!takeToken(ws, state)) {
      return reply(ws, { t: "error", code: "rate_limited" });
    }

    let message: { [field: string]: unknown };
    try {
      message = JSON.parse(raw) ?? {};
    } catch {
      return reply(ws, { t: "error", code: "bad_message" });
    }

    if (message.t === "ice") {
      return reply(ws, { t: "ice", ...(await this.iceServers(state, message.room === true)) });
    }
    if (message.t === "call") {
      const report = readCall(state.id, message);
      if (!report) return reply(ws, { t: "error", code: "bad_message" });
      // Visitors tell their own server.
      if (state.visiting) return;
      if (await this.mayDoThisHour("calls", CALL_REPORTS_PER_HOUR)) {
        this.record((records) => records.called(report));
      }
      return;
    }
    if (typeof message.name === "string" && SCRAMBLED.test(message.name)) {
      const answer = await this.handleName(state.id, message.name, message);
      if (answer) return reply(ws, answer);
    }
    if (
      message.t === "send" &&
      typeof message.to === "string" &&
      DEVICE_ID.test(message.to) &&
      message.to !== state.id &&
      message.data !== undefined
    ) {
      const { to } = message;
      let delivered = false;
      try {
        delivered = await this.peer(to).deliver(state.id, state.visiting, JSON.stringify(message.data));
      } catch {
        // A stub stays broken after an error, so the next message needs a new one.
        this.peers.delete(to);
      }
      if (!delivered) reply(ws, { t: "offline", id: to });
      return;
    }
    reply(ws, { t: "error", code: "bad_message" });
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    ws.close();
    const { id, visiting } = ws.deserializeAttachment() as SocketState;
    const isReplaced = this.ctx.getWebSockets().some((s) => s !== ws && s.readyState === WebSocket.OPEN);
    if (!visiting && !isReplaced) this.record((records) => records.left(id, Date.now()));
  }

  private peer(id: string): DurableObjectStub<Device> {
    let peer = this.peers.get(id);
    if (!peer) {
      if (this.peers.size >= 20) this.peers.clear();
      peer = this.env.DEVICES.getByName(id);
      this.peers.set(id, peer);
    }
    return peer;
  }

  /** Called by the sender's object. Returns false when this device is offline. */
  async deliver(from: string, visiting: boolean, data: string): Promise<boolean> {
    const ws = this.ctx.getWebSockets().find((s) => s.readyState === WebSocket.OPEN);
    if (!ws) return false;
    // A locked server isn't there to connect strangers with each other.
    const { visiting: alsoVisiting } = ws.deserializeAttachment() as SocketState;
    if (visiting && alsoVisiting && (await settingsOf(this.env)).serverKey) return false;
    ws.send(`{"t":"message","from":${JSON.stringify(from)},"data":${data}}`);
    return true;
  }

  /** Returns nothing for a message that makes no sense. */
  private async handleName(
    id: string,
    name: string,
    { t, key, data }: { t?: unknown; key?: unknown; data?: unknown },
  ): Promise<object | undefined> {
    const entry = this.env.NAMES.getByName(name);
    if (t === "release") {
      await entry.release(id);
      await this.ctx.storage.delete("name");
      return { t: "released", name };
    }
    if (typeof key !== "string" || !SCRAMBLED.test(key)) return;
    if (t === "find") {
      // The same answer for a wrong key and a name nobody has, so names can't be explored.
      const found = await entry.find(key);
      return found === null ? { t: "unknown", name } : { t: "found", name, data: found };
    }
    if (t === "claim" && typeof data === "string" && data.length <= MAX_NAME_DATA) {
      if (!(await this.mayDoThisHour("claims", CLAIMS_PER_HOUR))) {
        return { t: "error", code: "rate_limited" };
      }
      if (!(await entry.claim(id, key, data))) return { t: "taken", name };
      // One name for each device.
      const old = await this.ctx.storage.get<string>("name");
      if (old !== undefined && old !== name) await this.env.NAMES.getByName(old).release(id);
      await this.ctx.storage.put("name", name);
      return { t: "claimed", name };
    }
  }

  private async mayDoThisHour(what: string, limit: number): Promise<boolean> {
    return (await countThisHour(this.ctx.storage, what, limit)) < limit;
  }

  /** Offers the owner's TURN relay, or else a room here, for apps that know how to use one. */
  private async iceServers(
    state: SocketState,
    knowsRooms: boolean,
  ): Promise<{ servers: IceServer[]; relay: boolean; room?: string }> {
    const { relay, serverKey } = await settingsOf(this.env);
    const isStranger = state.visiting && serverKey;
    if (isStranger || !(relay || knowsRooms) || !(await this.mayDoThisHour("turn", RELAYS_PER_HOUR))) {
      return { servers: STUN_ONLY, relay: false };
    }
    const servers = relay && (await logIntoRelay(relay));
    if (servers) return { servers, relay: true };
    const room = knowsRooms ? await openRoom(this.env) : undefined;
    return { servers: STUN_ONLY, relay: room !== undefined, room };
  }
}

/** A device can only report its own calls. */
function readCall(id: string, message: { [field: string]: unknown }): CallReport | null {
  const { with: other, number, called, seconds, relayed, ping, over, ago } = message;
  const isCount = (value: unknown, most: number): value is number =>
    Number.isInteger(value) && (value as number) >= 0 && (value as number) <= most;
  if (typeof other !== "string" || !DEVICE_ID.test(other) || other === id) return null;
  if (!isCount(number, 0xffff_ffff) || !isCount(seconds, LONGEST_CALL_SECONDS)) return null;
  return {
    caller: called === true ? id : other,
    callee: called === true ? other : id,
    number,
    seconds,
    relayed: relayed === true,
    ping: isCount(ping, 60_000) ? ping : null,
    over: over === true,
    ago: isCount(ago, LONGEST_CALL_SECONDS) ? ago : 0,
  };
}

interface NameEntry {
  owner: string;
  /** A hash of the scrambled key. */
  key: string;
  /** Says how to reach the owner. Encrypted by the app, with the key. */
  data: string;
  renewed: number;
}

/**
 * One instance per username, under the username's hash. Neither the username, nor
 * its key, nor the server its owner uses can be read here.
 */
export class Name extends DurableObject<Env> {
  /** Returns false when someone else has this name. */
  async claim(owner: string, key: string, data: string): Promise<boolean> {
    const entry = await this.entry();
    if (entry && entry.owner !== owner) return false;
    const renewed = Date.now();
    await this.ctx.storage.put<NameEntry>("entry", { owner, key: await sha256(key), data, renewed });
    return true;
  }

  async release(owner: string): Promise<void> {
    if ((await this.entry())?.owner === owner) await this.ctx.storage.deleteAll();
  }

  async find(key: string): Promise<string | null> {
    const entry = await this.entry();
    if (!entry) return null;
    if ((await countedThisHour(this.ctx.storage, "wrong")) >= WRONG_KEYS_PER_HOUR) return null;
    if ((await sha256(key)) === entry.key) return entry.data;
    await countThisHour(this.ctx.storage, "wrong", WRONG_KEYS_PER_HOUR);
    return null;
  }

  private async entry(): Promise<NameEntry | undefined> {
    const entry = await this.ctx.storage.get<NameEntry>("entry");
    return entry && Date.now() - entry.renewed < KEEP_NAME_MS ? entry : undefined;
  }
}

interface Hourly {
  hour: number;
  count: number;
}

const thisHour = () => Math.floor(Date.now() / 3_600_000);

/** Counts one more, up to the limit. Returns the count before it. */
async function countThisHour(storage: DurableObjectStorage, what: string, limit: number): Promise<number> {
  const count = await countedThisHour(storage, what);
  if (count < limit) await storage.put<Hourly>(what, { hour: thisHour(), count: count + 1 });
  return count;
}

async function countedThisHour(storage: DurableObjectStorage, what: string): Promise<number> {
  const used = await storage.get<Hourly>(what);
  return used?.hour === thisHour() ? used.count : 0;
}

function takeToken(ws: WebSocket, state: SocketState): boolean {
  const now = Date.now();
  const refill = ((now - state.refilledAt) / 1000) * REFILL_PER_SECOND;
  const tokens = Math.min(BURST, state.tokens + refill);
  const allowed = tokens >= 1;
  ws.serializeAttachment({
    ...state,
    tokens: allowed ? tokens - 1 : tokens,
    refilledAt: now,
  } satisfies SocketState);
  return allowed;
}

function reply(ws: WebSocket, message: object): void {
  ws.send(JSON.stringify(message));
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
