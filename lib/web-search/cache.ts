/**
 * SQLite-backed cache for normalized queries and extracted page content.
 *
 * Storage: .local-search/db/search-cache.sqlite  (better-sqlite3, zero-
 * footprint on startup — file is only opened on first cache read/write).
 *
 * Two tables:
 *   query_cache(query_hash, freshness, plan_json, hits, created_at, expires_at)
 *   page_cache (url_hash, url, extracted, tier, cached_at, expires_at)
 *
 * §5g (2026-11-13 brief) KEY LAW — "include actual retrieval-affecting
 * settings in cache keys": every input that changes what a row STORES must
 * change the row's IDENTITY, or one retrieval silently impersonates another.
 *   query_cache key  = per-plan (query|freshness|intent|preferredDomains|
 *                    normalized relevanceAnchor), sorted, PLUS the Google
 *                    ranking region (gl). The anchor gates the fused-pool
 *                    relevance floor in metasearch — which results survive
 *                    into results_json depends on it — and Google's gl
 *                    region rewrites Google's contribution; the DB outlives
 *                    OS-locale changes.
 *   page_cache key   = url PLUS the body-affecting kill-switch settings
 *                    (adblock: ad-ridden vs clean body; browser pool:
 *                    JS-rendered vs raw-DOM body).
 * Fingerprints are SCOPED to what each table's content actually consumes
 * (gl never touches page bodies; extraction switches never touch SERPs) —
 * over-inclusion would shred the legitimate hit rate the cache exists for.
 *
 * Wall-clock TTL (5 hours real-world time, NOT process uptime):
 *   - Every row stores `created_at` and `expires_at` as Unix epoch
 *     milliseconds (Date.now()), so the expiry survives app restarts.
 *   - `purgeExpiredCache()` deletes expired rows on startup, on every
 *     read/write, and via a 15-minute background sweep.
 *   - After each purge, `PRAGMA incremental_vacuum` + `wal_checkpoint`
 *     physically shrink the .db and .db-wal files on disk.
 *   - Configurable via WEB_SEARCH_CACHE_TTL_MS (default 5 * 60 * 60 * 1000).
 */
import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { mkdirSync } from "node:fs";
import type { SearchPlan, RankedResult } from "./metasearch";
import { systemGl } from "./engines";
import { adblockDisabled } from "./adblock";
import { browserPoolDisabled } from "./agentBrowser";

const DB_PATH = join(
  process.cwd(),
  ".local-search",
  "db",
  "search-cache.sqlite",
);

/**
 * Wall-clock TTL: 5 hours of real-world time (not process uptime).
 * Override with WEB_SEARCH_CACHE_TTL_MS if a different retention is needed.
 */
export const CACHE_TTL_MS: number = (() => {
  const raw = process.env.WEB_SEARCH_CACHE_TTL_MS;
  const parsed = raw ? parseInt(raw, 10) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 5 * 60 * 60 * 1000;
})();

/**
 * §24 TTL audit (2026-10-30): a time-scoped run (freshness day/week) must
 * not replay a 5-hour-old SERP on the next "breaking news" question. Fresh
 * rows cap at 15 min; page_cache keeps full retention (shortcut: page
 * bodies churn slowly; fresh SERPs surface new URLs whose extraction was
 * never cached anyway).
 */
export const FRESH_QUERY_TTL_MS = 15 * 60_000;

/**
 * §11.11: freshness "realtime" rows (prices, scores, status pages) cap at
 * 5 minutes. The READ side never replays them at all (live_required skips
 * the query cache outright); this TTL only bounds what a concurrent run
 * may have written moments earlier. Rust mirror: `REALTIME_QUERY_TTL_MS`.
 */
export const REALTIME_QUERY_TTL_MS = 5 * 60_000;

let _db: Database.Database | null = null;
let _purgeSweepStarted = false;
let _lastPurgeCheck = 0; // ms timestamp of last non-blocking purge check

/** 15-minute non-blocking background sweep (unref'd so it never keeps the process alive). */
const PURGE_SWEEP_INTERVAL_MS = 15 * 60 * 1000;

function db(): Database.Database {
  if (_db) return _db;
  mkdirSync(join(process.cwd(), ".local-search", "db"), { recursive: true });
  _db = new Database(DB_PATH);
  _db.pragma("journal_mode = WAL");
  _db.pragma("auto_vacuum = INCREMENTAL"); // required for incremental_vacuum
  _db.exec(`
    CREATE TABLE IF NOT EXISTS query_cache (
      query_hash  TEXT PRIMARY KEY,
      freshness   TEXT NOT NULL DEFAULT 'standard',
      plan_json   TEXT NOT NULL,
      results_json TEXT NOT NULL,
      hits        INTEGER NOT NULL DEFAULT 0,
      created_at  INTEGER NOT NULL,
      expires_at  INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS page_cache (
      url_hash   TEXT PRIMARY KEY,
      url        TEXT NOT NULL,
      extracted  TEXT NOT NULL,
      tier       TEXT NOT NULL DEFAULT 'direct',
      cached_at  INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_page_expires ON page_cache(expires_at);
    CREATE INDEX IF NOT EXISTS idx_query_expires ON query_cache(expires_at);
  `);
  // Retain the bounded set of URLs alongside their source, with the same TTL.
  if (!_db.prepare("SELECT 1 FROM pragma_table_info('page_cache') WHERE name='images_json'").get()) {
    _db.exec("ALTER TABLE page_cache ADD COLUMN images_json TEXT");
  }
  // Enable auto_vacuum on existing DBs that predate this change
  _db.pragma("auto_vacuum = INCREMENTAL");
  return _db;
}

/**
 * Delete all expired rows from both cache tables, then run
 * `PRAGMA incremental_vacuum` + `PRAGMA wal_checkpoint(TRUNCATE)` so
 * the .db and .db-wal files on disk physically shrink.
 *
 * Called automatically on:
 *   1. Module init (first cache access) — wipes stale data from earlier sessions
 *   2. Every read/write (throttled to at most once per 60 seconds)
 *   3. 15-minute background sweep (setInterval, unref'd)
 */
export function purgeExpiredCache(): number {
  const d = db();
  const now = Date.now();
  const q = d.prepare(`DELETE FROM query_cache WHERE expires_at <= ?`);
  const p = d.prepare(`DELETE FROM page_cache WHERE expires_at <= ?`);
  const qInfo = q.run(now);
  const pInfo = p.run(now);
  // Physically reclaim the freed pages — safe to run on every purge
  // (a no-op when there is nothing to reclaim).
  try {
    d.pragma("incremental_vacuum");
    d.pragma("wal_checkpoint(TRUNCATE)");
  } catch {
    /* vacuum can fail on a locked WAL — non-fatal */
  }
  const total = qInfo.changes + pInfo.changes;
  if (total > 0) {
    // eslint-disable-next-line no-console
    console.log(
      `[web-search/cache] purged ${total} expired rows (${qInfo.changes} query, ${pInfo.changes} page) and re-vacuumed DB`,
    );
  }
  return total;
}

/**
 * Throttled non-blocking purge: call on every cache read/write.
 * At most one purge runs per 60 seconds to avoid overhead on hot paths.
 */
function maybePurge(): void {
  const now = Date.now();
  if (now - _lastPurgeCheck < 60_000) return;
  _lastPurgeCheck = now;
  // (brief §10) The purge rides on the hot read/write path, so a BUSY/corrupt
  // DB here must NOT escape into the caller's retrieval: degrade silently-ish
  // and let the wrapped read/write decide miss-vs-no-write.
  try {
    purgeExpiredCache();
  } catch (err) {
    cacheDiag("purge", err);
  }
}

/** Shared degrade diagnostic (brief §10: cache is an optimization, never a dependency). */
function cacheDiag(what: string, err: unknown): void {
  // eslint-disable-next-line no-console
  console.warn(
    `[web-search/cache] ${what} failed — cache degrades (user data untouched):`,
    err instanceof Error ? err.message : String(err),
  );
}

/**
 * Start the 15-minute background sweep (idempotent — safe to call
 * multiple times). The timer is unref'd so it never prevents the
 * process from exiting.
 */
export function startPurgeSweep(): void {
  if (_purgeSweepStarted) return;
  _purgeSweepStarted = true;
  const timer = setInterval(() => {
    try {
      purgeExpiredCache();
    } catch {
      /* DB may be closed — ignore */
    }
  }, PURGE_SWEEP_INTERVAL_MS);
  timer.unref(); // don't keep the event loop alive
  // Purge immediately on startup (handles the "closed app, reopened 6h later" case)
  try {
    purgeExpiredCache();
  } catch (err) {
    cacheDiag("startup purge", err);
  }
}

export function hash(s: string): string {
  return createHash("sha256").update(s).digest("hex").slice(0, 32);
}

/* ── query cache ───────────────────────────────────────────────────────── */

export function queryCacheKey(plans: SearchPlan[], gl: string = systemGl()): string {
  // (audit 2026-11-04) freshness is part of the KEY: the engine applies
  // time filters per freshness tier, so "zepto bread price" as realtime
  // and as "any" produce DIFFERENT SERPs with different TTLs. Query-only
  // keys let a 5-hour "any" row answer a realtime run — freshness leak.
  // §9: intent and preferredDomains are retrieval-affecting too — the
  // planner picks different vertical sources for news vs shopping intent
  // and restricts the SERP for site-scoped plans, so the SAME query with
  // a different intent/domain scope is a DIFFERENT retrieval and must not
  // share a cache row (one plan's SERP poisoning another's answer).
  const normalized = plans
    .map((p) => {
      const domains = [...(p.preferredDomains ?? [])]
        .map((d) => d.toLowerCase().trim())
        .sort()
        .join(",");
      // §5g: the anchor is retrieval-affecting — the fused-pool relevance
      // floor (metasearch) filters results_json per ANCHOR token set, so
      // two turns sharing plan tuples but different anchors produce
      // DIFFERENT cached pools and must not share a row. Normalized with
      // the same case/whitespace folding as queries.
      const anchor = (p.relevanceAnchor ?? "").toLowerCase().replace(/\s+/g, " ").trim();
      return `${p.query.toLowerCase().trim()}|${p.freshness ?? "any"}|${p.intent ?? "general"}|${domains}|${anchor}`;
    })
    .sort()
    .join("|");
  // §5g: Google's gl region (machine Intl locale) re-ranks Google's SERP
  // contribution, and this DB persists across OS-locale changes. `gl` is
  // injectable for deterministic tests (same pattern as freshnessFit's
  // nowMs); production call sites pass nothing.
  return hash(`${normalized}::gl=${gl.toLowerCase()}`);
}

/**
 * §5g page_cache key. The stored BODY depends on extraction settings that
 * never appear in the URL: the adblock kill-switch (ad-ridden vs clean
 * text) and the browser-pool kill-switch (JS-rendered vs raw-DOM text).
 * Settings are read per call so a flag flip can never resurrect a row
 * written under the opposite regime. Fingerprints stay SCOPED: the gl
 * region changes SERP composition, not page bodies, so it is absent here.
 */
export function pageCacheKey(
  url: string,
  fingerprint: string = `ab=${adblockDisabled() ? 1 : 0}|bw=${browserPoolDisabled() ? 1 : 0}`,
): string {
  return hash(`${url}|${fingerprint}`);
}

export function getCachedQuery(
  plans: SearchPlan[],
): { results: RankedResult[]; freshness: string } | null {
  maybePurge();
  const key = queryCacheKey(plans);
  // (brief §10) A cache READ outage (BUSY, corrupt file, open failure)
  // degrades to a MISS — retrieval continues against the live engines.
  let row:
    | { results_json: string; freshness: string; expires_at: number }
    | undefined;
  try {
    row = db()
      .prepare(
        `SELECT results_json, freshness, expires_at FROM query_cache
         WHERE query_hash = ? AND expires_at > ?`,
      )
      .get(key, Date.now()) as
      | { results_json: string; freshness: string; expires_at: number }
      | undefined;
  } catch (err) {
    cacheDiag("query read", err);
    return null;
  }
  if (!row) return null;
  try {
    const results = JSON.parse(row.results_json) as RankedResult[];
    // A zero-result row means that run was starved (engine breakers /
    // outage), not that the web has nothing — treat it as a miss so a
    // poisoned entry can never short-circuit a later healthy run.
    if (results.length === 0) return null;
    return { results, freshness: row.freshness };
  } catch {
    return null;
  }
}

export function putCachedQuery(
  plans: SearchPlan[],
  results: RankedResult[],
  freshness: string,
): void {
  maybePurge();
  // Never persist a zero-result SERP: it would poison this plan set for
  // the whole TTL and the next run would replay emptiness in milliseconds.
  if (results.length === 0) return;
  const key = queryCacheKey(plans);
  const now = Date.now();
  // (brief §10) A cache WRITE outage degrades to no-write: the run's
  // results still cross to the caller; only future reuse is lost.
  try {
    db()
      .prepare(
        `INSERT INTO query_cache (query_hash, freshness, plan_json, results_json, hits, created_at, expires_at)
         VALUES (?, ?, ?, ?, 0, ?, ?)
         ON CONFLICT(query_hash) DO UPDATE SET
           freshness = excluded.freshness,
           results_json = excluded.results_json,
           created_at = excluded.created_at,
           expires_at = excluded.expires_at,
           hits = query_cache.hits + 1`,
      )
      .run(
        key,
        freshness,
        JSON.stringify(plans),
        JSON.stringify(results),
        now,
        now + (freshness === "realtime"
          ? Math.min(CACHE_TTL_MS, REALTIME_QUERY_TTL_MS)
          : freshness === "day" || freshness === "week"
          ? Math.min(CACHE_TTL_MS, FRESH_QUERY_TTL_MS)
          : CACHE_TTL_MS),
      );
  } catch (err) {
    cacheDiag("query write", err);
  }
}

/* ── page cache ──────────────────────────────────────────────────────── */

export function getCachedPage(url: string): {
  extracted: string;
  tier: string;
  images?: string[];
} | null {
  maybePurge();
  const key = pageCacheKey(url);
  // (audit 2026-11-04) A cache READ failure (SQLITE_BUSY from a concurrent
  // writer, corrupt row) must degrade to a miss, never reject the whole
  // extraction call — a cache is an optimization, not a dependency.
  try {
    const row = db()
      .prepare(
        `SELECT extracted, tier, images_json FROM page_cache
         WHERE url_hash = ? AND expires_at > ?`,
      )
      .get(key, Date.now()) as
      | { extracted: string; tier: string; images_json: string | null }
      | undefined;
    if (!row) return null;
    const images = row.images_json && JSON.parse(row.images_json);
    return { extracted: row.extracted, tier: row.tier,
      ...(Array.isArray(images) && images.length <= 8 &&
        images.every(u => typeof u === "string" && /^https?:\/\//i.test(u)) ? { images } : {}) };
  } catch {
    return null;
  }
}

/**
 * Cache a full page extraction. Only called when a high-signal tier
 * (direct / adapter / metadata / jina / wayback) produced a real
 * extraction with ≥200 chars of meaningful content.
 *
 * Never cache snippet-only fallbacks, WAF challenge pages, or any
 * degraded / empty content — those would poison subsequent reads.
 */
export function putCachedPage(
  url: string,
  extracted: string,
  tier: "direct" | "jina" | "adapter" | "metadata" | "wayback" | "browser",
  images?: string[],
): void {
  // Refuse to write if the extracted content is a degraded snippet
  // (<200 chars of signal) or contains WAF challenge boilerplate.
  const signal = extracted.replace(/\s+/g, " ").trim();
  if (signal.length < 200) return;

  maybePurge();
  const now = Date.now();
  // (brief §10) A cache WRITE outage degrades to no-write (see putCachedQuery).
  try {
    db()
      .prepare(
        `INSERT INTO page_cache (url_hash, url, extracted, tier, cached_at, expires_at, images_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(url_hash) DO UPDATE SET
           images_json = excluded.images_json,
           extracted = excluded.extracted,
           tier = excluded.tier,
           cached_at = excluded.cached_at,
           expires_at = excluded.expires_at`,
      )
      .run(
        pageCacheKey(url),
        url,
        extracted, // full text — no truncation
        tier,
        now,
        now + CACHE_TTL_MS,
        images?.length ? JSON.stringify(images.slice(0, 8)) : null,
      );
  } catch (err) {
    cacheDiag("page write", err);
  }
}

/** Close the DB handle (used by tests / process exit). */
export function closeCache(): void {
  _db?.close();
  _db = null;
}
