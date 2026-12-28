// What the admin page shows, kept in a D1 database: this server's name, the
// devices that live here, and when and how long they were in calls. Nothing else
// is known here: no names of people, no codes, no screens and no files.

export interface CallReport {
  caller: string;
  callee: string;
  /** Picked by the caller. Both PCs report the same call under it. */
  number: number;
  seconds: number;
  relayed: boolean;
  /** In milliseconds, there and back. */
  ping: number | null;
  over: boolean;
  /** Seconds since it ended, for a PC that lost its connection here. */
  ago: number;
}

export interface DeviceRow {
  id: string;
  name: string;
  version: string;
  first_seen: number;
  last_seen: number;
  calls: number;
  seconds: number;
}

export interface CallRow {
  caller: string;
  callee: string;
  caller_name: string | null;
  callee_name: string | null;
  started: number;
  updated: number;
  seconds: number;
  relayed: number;
  ping: number | null;
  ended: number | null;
}

export const DAY = 24 * 3_600_000;
const KEEP_CALLS = 90 * DAY;
/** Cloudflare's daily limits start again at midnight UTC. */
const utcDay = () => Math.floor(Date.now() / DAY);
/** The app reports a running call every minute. */
export const CALL_IS_ON_FOR = 150_000;
export const DEVICES_PER_PAGE = 50;

const TABLES = [
  "CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
  `CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', version TEXT NOT NULL DEFAULT '',
    first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL, online INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS calls (
    caller TEXT NOT NULL, callee TEXT NOT NULL, number INTEGER NOT NULL,
    started INTEGER NOT NULL, updated INTEGER NOT NULL, seconds INTEGER NOT NULL,
    relayed INTEGER NOT NULL, ping INTEGER, ended INTEGER,
    PRIMARY KEY (caller, callee, number))`,
  "CREATE TABLE IF NOT EXISTS relay_use (day INTEGER PRIMARY KEY, messages INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS calls_by_time ON calls (started)",
  "CREATE INDEX IF NOT EXISTS calls_by_callee ON calls (callee, started)",
];

// Requests share these. A change on the page reaches every place Cloudflare runs this
// in at most this time.
const SETTINGS_LAST = 20_000;
let hasTables = false;
let known: { settings: ReadonlyMap<string, string>; at: number } | undefined;

export class Records {
  constructor(private readonly db: D1Database) {}

  private async ready(): Promise<D1Database> {
    if (!hasTables) {
      await this.db.batch(TABLES.map((table) => this.db.prepare(table)));
      hasTables = true;
    }
    return this.db;
  }

  /** Before its owner gives it a name, a server doesn't let anyone in. */
  async settings(isFresh = false): Promise<ReadonlyMap<string, string>> {
    if (known?.settings.has("name") && !isFresh && Date.now() - known.at < SETTINGS_LAST) return known.settings;
    const db = await this.ready();
    const { results } = await db.prepare("SELECT key, value FROM settings").all<{ key: string; value: string }>();
    known = { settings: new Map(results.map(({ key, value }) => [key, value])), at: Date.now() };
    return known.settings;
  }

  /** `null` takes a setting away. */
  async set(changes: Record<string, string | null>): Promise<void> {
    const db = await this.ready();
    await db.batch(
      Object.entries(changes).map(([key, value]) =>
        value === null
          ? db.prepare("DELETE FROM settings WHERE key = ?1").bind(key)
          : db.prepare("INSERT INTO settings VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2").bind(key, value),
      ),
    );
    known = undefined;
  }

  async arrived(id: string, version: string): Promise<void> {
    const db = await this.ready();
    await db
      .prepare(
        `INSERT INTO devices (id, version, first_seen, last_seen, online) VALUES (?1, ?2, ?3, ?3, 1)
         ON CONFLICT (id) DO UPDATE SET version = ?2, last_seen = ?3, online = 1`,
      )
      .bind(id, version, Date.now())
      .run();
  }

  async left(id: string, at: number): Promise<void> {
    const db = await this.ready();
    await db
      .prepare("UPDATE devices SET online = 0, last_seen = MAX(last_seen, ?2) WHERE id = ?1")
      .bind(id, at)
      .run();
  }

  /** The first report adds a call, and later ones from either PC only extend it. */
  async called(report: CallReport): Promise<void> {
    const db = await this.ready();
    const { caller, callee, number, seconds, relayed, ping, over, ago } = report;
    const now = Date.now() - ago * 1000;
    await db
      .prepare(
        `INSERT INTO calls (caller, callee, number, started, updated, seconds, relayed, ping, ended)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT (caller, callee, number) DO UPDATE SET
           updated = MAX(updated, ?5), seconds = MAX(seconds, ?6), relayed = ?7,
           ping = COALESCE(?8, ping), ended = COALESCE(ended, ?9)`,
      )
      .bind(caller, callee, number, now - seconds * 1000, now, seconds, Number(relayed), ping, over ? now : null)
      .run();
  }

  async devices(page: number): Promise<{ rows: DeviceRow[]; total: number; online: number }> {
    const db = await this.ready();
    const [rows, counts] = await db.batch<DeviceRow | { total: number; online: number | null }>([
      db
        .prepare(
          `SELECT d.id, d.name, d.version, d.first_seen, d.last_seen,
             COUNT(c.number) AS calls, COALESCE(SUM(c.seconds), 0) AS seconds
           FROM (SELECT * FROM devices ORDER BY online DESC, last_seen DESC, id LIMIT ?1 OFFSET ?2) d
           LEFT JOIN calls c ON c.started > ?3 AND (c.caller = d.id OR c.callee = d.id)
           GROUP BY d.id ORDER BY d.online DESC, d.last_seen DESC, d.id`,
        )
        .bind(DEVICES_PER_PAGE, (page - 1) * DEVICES_PER_PAGE, Date.now() - 30 * DAY),
      db.prepare("SELECT COUNT(*) AS total, SUM(online) AS online FROM devices"),
    ]);
    const { total, online } = counts.results[0] as { total: number; online: number | null };
    return { rows: rows.results as DeviceRow[], total, online: online ?? 0 };
  }

  async latestCalls(limit: number): Promise<CallRow[]> {
    const db = await this.ready();
    const { results } = await db
      .prepare(
        `SELECT c.*, a.name AS caller_name, b.name AS callee_name FROM calls c
         LEFT JOIN devices a ON a.id = c.caller LEFT JOIN devices b ON b.id = c.callee
         ORDER BY c.started DESC LIMIT ?1`,
      )
      .bind(limit)
      .all<CallRow>();
    return results;
  }

  /** `offset` moves midnight to where the owner is, in milliseconds. */
  async days(since: number, offset: number): Promise<Map<number, { calls: number; seconds: number }>> {
    const db = await this.ready();
    const { results } = await db
      .prepare(
        `SELECT (started + ?2) / ${DAY} AS day, COUNT(*) AS calls, SUM(seconds) AS seconds
         FROM calls WHERE started >= ?1 GROUP BY day`,
      )
      .bind(since, offset)
      .all<{ day: number; calls: number; seconds: number }>();
    return new Map(results.map(({ day, calls, seconds }) => [Math.floor(day), { calls, seconds }]));
  }

  async rename(id: string, name: string): Promise<void> {
    const db = await this.ready();
    await db.prepare("UPDATE devices SET name = ?2 WHERE id = ?1").bind(id, name).run();
  }

  /** A device that connects again comes back, without its name and calls. */
  async forget(id: string): Promise<void> {
    const db = await this.ready();
    await db.batch([
      db.prepare("DELETE FROM calls WHERE caller = ?1 OR callee = ?1").bind(id),
      db.prepare("DELETE FROM devices WHERE id = ?1").bind(id),
    ]);
  }

  async forgetOldCalls(): Promise<void> {
    const db = await this.ready();
    await db.batch([
      db.prepare("DELETE FROM calls WHERE started < ?1").bind(Date.now() - KEEP_CALLS),
      db.prepare("DELETE FROM relay_use WHERE day < ?1").bind(utcDay()),
    ]);
  }

  /** Counts what went through the relay, and returns how much that is today. */
  async relayed(messages: number): Promise<number> {
    const db = await this.ready();
    const total = await db
      .prepare(
        `INSERT INTO relay_use VALUES (?1, ?2)
         ON CONFLICT (day) DO UPDATE SET messages = messages + ?2 RETURNING messages`,
      )
      .bind(utcDay(), messages)
      .first<number>("messages");
    return total ?? 0;
  }

  async relayedToday(): Promise<number> {
    const db = await this.ready();
    const query = db.prepare("SELECT messages FROM relay_use WHERE day = ?1").bind(utcDay());
    return (await query.first<number>("messages")) ?? 0;
  }
}
