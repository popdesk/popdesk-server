import { DurableObject } from "cloudflare:workers";
import type { Env } from "./index.ts";

export const MIN_PASSWORD = 10;
export const MAX_PASSWORD = 200;
/** The most that Workers allow. */
const ITERATIONS = 100_000;
const GUESSES_PER_HOUR = 20;
const ADDRESSES_KEPT = 10_000;

interface Password {
  salt: Uint8Array;
  hash: ArrayBuffer;
}

interface Guesses {
  hour: number;
  /** How often each address guessed. It's forgotten after an hour. */
  from: Map<string, number>;
}

/**
 * There's one instance, called "owner". It keeps the owner's password, which can't be
 * read back from here. Hashing takes longer than a Worker may on the free plan, and an
 * object has the time for it.
 */
export class Owner extends DurableObject<Env> {
  /** The secret signs the owner's cookie. */
  async state(): Promise<{ hasPassword: boolean; secret: string }> {
    const hasPassword = (await this.ctx.storage.get("password")) !== undefined;
    return { hasPassword, secret: (await this.ctx.storage.get<string>("secret")) ?? (await this.newSecret()) };
  }

  /** Whoever comes first owns the server. Returns false for everyone after that. */
  async claim(password: string): Promise<boolean> {
    const made = await make(password);
    if ((await this.ctx.storage.get("password")) !== undefined) return false;
    await this.ctx.storage.put<Password>("password", made);
    return true;
  }

  /** Signs out every browser. */
  async change(password: string): Promise<void> {
    const made = await make(password);
    await this.ctx.storage.put<Password>("password", made);
    await this.newSecret();
  }

  async check(password: string, address: string): Promise<"right" | "wrong" | "wait"> {
    const hour = Math.floor(Date.now() / 3_600_000);
    const saved = await this.ctx.storage.get<Guesses>("guesses");
    const guesses = saved?.hour === hour ? saved : { hour, from: new Map<string, number>() };
    const before = guesses.from.get(address) ?? 0;
    if (before >= GUESSES_PER_HOUR) return "wait";
    if (guesses.from.size >= ADDRESSES_KEPT) guesses.from.clear();
    // Counted before the slow part, so many guesses at once don't slip through.
    guesses.from.set(address, before + 1);
    await this.ctx.storage.put("guesses", guesses);

    const real = await this.ctx.storage.get<Password>("password");
    if (!real || !crypto.subtle.timingSafeEqual(await hash(password, real.salt), real.hash)) return "wrong";
    const now = await this.ctx.storage.get<Guesses>("guesses");
    if (now?.from.delete(address)) await this.ctx.storage.put("guesses", now);
    return "right";
  }

  private async newSecret(): Promise<string> {
    const secret = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
    await this.ctx.storage.put("secret", secret);
    return secret;
  }
}

async function make(password: string): Promise<Password> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { salt, hash: await hash(password, salt) };
}

async function hash(password: string, salt: Uint8Array): Promise<ArrayBuffer> {
  const typed = new TextEncoder().encode(password.normalize("NFKC"));
  const key = await crypto.subtle.importKey("raw", typed, "PBKDF2", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS }, key, 256);
}
