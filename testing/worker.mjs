// Runs the real Worker locally and talks to it the way PCs and browsers would.
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const wrangler = path.join(root, "node_modules/wrangler/bin/wrangler.js");
const env = { ...process.env, CI: "1" };
const servers = [];
export const PASSWORD = "three little words";
export const secret = (name) => name.padEnd(40, "x");

/** Starts the Worker on its own port, with its own empty storage. */
export async function startEmpty(port, ...vars) {
  const folder = mkdtempSync(path.join(tmpdir(), "popdesk-server-"));
  const args = [wrangler, "dev", "--port", String(port), "--inspector-port", String(port + 500), "--persist-to", folder];
  if (vars.length) args.push("--var", ...vars);
  const server = spawn(process.execPath, args, { cwd: root, stdio: ["ignore", "pipe", "pipe"], env });
  servers.push(server);
  let log = "";
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 150; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Worker did not start:\n${log}`);
}

/** The same, already set up by its owner. */
export async function start(port, ...vars) {
  await startEmpty(port, ...vars);
  const { status } = await post(port, "setup", { name: "Test server", password: PASSWORD, again: PASSWORD });
  if (status !== 303) throw new Error(`Setup answered ${status}`);
}

/** Presses a button on the admin page. */
export function post(port, action, fields, cookie, origin = `http://127.0.0.1:${port}`) {
  return fetch(`http://127.0.0.1:${port}/admin/${action}`, {
    method: "POST",
    redirect: "manual",
    headers: { Origin: origin, ...(cookie && { Cookie: cookie }) },
    body: new URLSearchParams(fields),
  });
}

export async function signIn(port, password = PASSWORD) {
  const response = await post(port, "sign-in", { password });
  return response.headers.get("set-cookie")?.split(";")[0];
}

after(() => {
  for (const { pid } of servers) {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      process.kill(pid);
    }
  }
});

/** Opens a device socket with an inbox that tests can await. */
export function connect(port, id, { key = secret(id), visit = false, serverKey, version } = {}) {
  return open(port, `ws?id=${id}${visit ? "&visit=1" : ""}${version ? `&version=${version}` : ""}`, {
    Authorization: `Bearer ${key}`,
    ...(serverKey && { "popdesk-key": serverKey }),
  });
}

/** Goes into a room of the relay, as "viewer" or "host". */
export const enter = (port, room, side) => open(port, `relay?room=${room}&side=${side}`);

async function open(port, path, headers = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/${path}`, { headers });
  ws.binaryType = "arraybuffer";
  const inbox = [];
  const waiting = [];
  ws.addEventListener("message", ({ data }) => {
    const next = waiting.shift();
    next ? next(data) : inbox.push(data);
  });
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", () => reject(new Error("connection refused")));
  });
  const nextRaw = () =>
    inbox.length
      ? Promise.resolve(inbox.shift())
      : new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("no message within 5 s")), 5000);
          waiting.push((data) => {
            clearTimeout(timer);
            resolve(data);
          });
        });
  return {
    ws,
    nextRaw,
    next: async () => JSON.parse(await nextRaw()),
    send: (message) => ws.send(JSON.stringify(message)),
  };
}
