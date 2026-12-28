import { DurableObject } from "cloudflare:workers";
import type { Env } from "./index.ts";
import { Records } from "./records.ts";

/** Nobody can guess one, so knowing it is enough to come in. */
export const ROOM = /^[0-9a-f]{32}$/;
export const SIDES = ["viewer", "host"];

const OPEN_FOR = 24 * 3_600_000;
const MAX_MESSAGE_BYTES = 64 * 1024;
/** The app bundles packets, and sends at most 200 bundles a second. */
const MESSAGES_PER_SECOND = 400;
/**
 * Cloudflare's free plan has 100,000 requests a day for Durable Objects, and 20
 * messages count as one. When they run out, nobody can call anyone until the next
 * day, so the relay stops at three quarters.
 */
const FREE_MESSAGES_PER_DAY = 1_500_000;
const COUNT_EVERY = 2000;
/** The app knows this number, and tells people what happened. */
const USED_UP = 4001;

/** Owners with a paid plan can allow more. */
export const messagesPerDay = (env: Env) => Number(env.RELAY_MESSAGES_PER_DAY) || FREE_MESSAGES_PER_DAY;

/** Returns nothing when the relay is used up for today. */
export async function openRoom(env: Env): Promise<string | undefined> {
  const used = await new Records(env.DB).relayedToday().catch((error) => {
    // A database that's down is no reason to keep people from calling each other.
    console.error("The database didn't answer", error);
    return 0;
  });
  if (used >= messagesPerDay(env)) return;
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const room = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  await env.ROOMS.getByName(room).open();
  return room;
}

/**
 * The relay for one call, used when the two PCs can't connect directly. Each PC
 * holds one socket, and whatever one sends goes to the other. It's encrypted
 * between the PCs, so it can't be read here.
 */
export class Room extends DurableObject<Env> {
  private uncounted = 0;
  private second = 0;
  private inThisSecond = new Map<string, number>();

  async open(): Promise<void> {
    await this.ctx.storage.put("open", true);
    await this.ctx.storage.setAlarm(Date.now() + OPEN_FOR);
  }

  async fetch(request: Request): Promise<Response> {
    if (!(await this.ctx.storage.get<boolean>("open"))) {
      return new Response("There's no such room", { status: 404 });
    }
    const side = new URL(request.url).searchParams.get("side")!;
    for (const old of this.ctx.getWebSockets(side)) {
      old.close(4000, "Replaced by a newer connection");
    }
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [side]);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, packets: string | ArrayBuffer): Promise<void> {
    const [side] = this.ctx.getTags(ws);
    if (typeof packets === "string" || packets.byteLength > MAX_MESSAGE_BYTES || this.isFlooding(side)) {
      ws.close(1008, "Not something the app sends");
      return;
    }
    const other = SIDES.find((name) => name !== side);
    for (const peer of this.ctx.getWebSockets(other)) {
      if (peer.readyState === WebSocket.OPEN) peer.send(packets);
    }
    this.uncounted++;
    if (this.uncounted >= COUNT_EVERY) await this.count();
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    ws.close();
    await this.count();
  }

  /** Forgets the room, unless a very long call is still going on. */
  async alarm(): Promise<void> {
    if (this.ctx.getWebSockets().length) {
      await this.ctx.storage.setAlarm(Date.now() + OPEN_FOR);
    } else {
      await this.ctx.storage.deleteAll();
    }
  }

  private isFlooding(side: string): boolean {
    const second = Math.floor(Date.now() / 1000);
    if (second !== this.second) {
      this.second = second;
      this.inThisSecond.clear();
    }
    const count = (this.inThisSecond.get(side) ?? 0) + 1;
    this.inThisSecond.set(side, count);
    return count > MESSAGES_PER_SECOND;
  }

  private async count(): Promise<void> {
    const messages = this.uncounted;
    if (!messages) return;
    this.uncounted = 0;
    try {
      if ((await new Records(this.env.DB).relayed(messages)) < messagesPerDay(this.env)) return;
    } catch (error) {
      console.error("Couldn't count the relay's messages", error);
      return;
    }
    for (const ws of this.ctx.getWebSockets()) ws.close(USED_UP, "The relay is used up for today");
  }
}
