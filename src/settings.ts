import type { Env } from "./index.ts";
import { Records } from "./records.ts";

export interface Relay {
  id: string;
  token: string;
}

export interface Settings {
  isSetUp: boolean;
  /** Locks the server: without this key, a PC can only visit, to call one that lives here. */
  serverKey?: string;
  /** A TURN key at Cloudflare. Without one, the relay in `room.ts` is used. */
  relay?: Relay;
}

/** The owner sets these on the page. Secrets of the Worker win over them. */
export async function settingsOf(env: Env): Promise<Settings> {
  let saved: ReadonlyMap<string, string> = new Map();
  let isSetUp = true;
  try {
    saved = await new Records(env.DB).settings();
    isSetUp = saved.has("name");
  } catch (error) {
    // A database that's down is no reason to keep people from calling each other.
    console.error("The database didn't answer", error);
  }
  const id = env.TURN_KEY_ID ?? saved.get("relay-id");
  const token = env.TURN_KEY_API_TOKEN ?? saved.get("relay-token");
  return {
    isSetUp,
    serverKey: env.SERVER_KEY ?? saved.get("server-key"),
    relay: id && token ? { id, token } : undefined,
  };
}

export interface IceServer {
  urls: string[];
  username?: string;
  credential?: string;
}

const LOGIN_LASTS_SECONDS = 6 * 60 * 60;

/** A login for Cloudflare's relay, or null when it doesn't accept the key. */
export async function logIntoRelay({ id, token }: Relay): Promise<IceServer[] | null> {
  const response = await fetch(
    `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(id)}/credentials/generate-ice-servers`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: LOGIN_LASTS_SECONDS }),
    },
  );
  if (!response.ok) {
    console.error("The relay login failed", response.status, await response.text());
    return null;
  }
  return (await response.json<{ iceServers: IceServer[] }>()).iceServers;
}

/** Without letters and digits that look alike. */
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";

/** Such as k7mpq-x2vhd-9wrta-ce4nb, which has 99 random bits. */
export function newServerKey(): string {
  let key = "";
  while (key.length < 20) {
    for (const byte of crypto.getRandomValues(new Uint8Array(32))) {
      // Skips the last few values, so every letter is equally likely.
      if (byte < 248 && key.length < 20) key += LETTERS[byte % LETTERS.length];
    }
  }
  return key.match(/.{5}/g)!.join("-");
}
