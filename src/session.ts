// The cookie that keeps the owner signed in. It only proves that someone knew the
// password, and is signed with a random secret.

const COOKIE = "__Host-popdesk-admin";
const STAY_SIGNED_IN = 7 * 24 * 3600;
/** For `ADMIN_KEY`, a secret of the Worker that opens the page without the password. */
export const MIN_KEY_LENGTH = 20;

const encode = (text: string) => new TextEncoder().encode(text);

async function sign(key: string, text: string): Promise<string> {
  const usable = await crypto.subtle.importKey("raw", encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", usable, encode(text));
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Compares signatures of both, so the time it takes says nothing about them. */
export async function isSame(key: string, one: string, other: string): Promise<boolean> {
  return (await sign(key, `compare ${one}`)) === (await sign(key, `compare ${other}`));
}

export async function signIn(key: string): Promise<string> {
  const until = Math.floor(Date.now() / 1000) + STAY_SIGNED_IN;
  const value = `${until}.${await sign(key, `signed in until ${until}`)}`;
  return `${COOKIE}=${value}; Path=/; Max-Age=${STAY_SIGNED_IN}; HttpOnly; Secure; SameSite=Strict`;
}

export const signOut = () => `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;

export async function isSignedIn(request: Request, key: string): Promise<boolean> {
  const cookies = request.headers.get("Cookie") ?? "";
  const [, until, signature] = cookies.match(new RegExp(`(?:^|; )${COOKIE}=(\\d{1,12})\\.([0-9a-f]{64})(?:;|$)`)) ?? [];
  if (!until || Number(until) * 1000 < Date.now()) return false;
  return isSame(key, signature, await sign(key, `signed in until ${until}`));
}
