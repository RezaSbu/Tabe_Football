import path from "path";
import { INITIAL_DATABASE } from "./config";
import { sortNewsNewestFirst } from "../shared/newsSort";
import { logMessage } from "./utils/logger";

export let db: any = getInitialDatabase();

export function getInitialDatabase() {
  return JSON.parse(JSON.stringify(INITIAL_DATABASE));
}

export function loadDB() {
  return db;
}

export function setDb(newDb: any) {
  db = newDb;
  bumpDataRevision();
}

// Monotonic content revision for HTTP caching (ETag on /api/data).
// Bumped whenever served bytes may have changed: full object replacement
// (setDb), rollback (restoreDB), and every structural mutation batch
// (markTablesDirty in services/database). Deliberately NOT bumped by
// view/click counter flushes: counters are high-frequency and low-stakes,
// and bulk consumers already tolerate minutes-old data via their own TTL.
// A bump means "bytes may differ" (superset-safe); it never means "identical".
let dataRevision = 0;

export function getDataRevision(): number {
  return dataRevision;
}

export function bumpDataRevision(): number {
  dataRevision += 1;
  return dataRevision;
}

const BOOT_ID = Math.random().toString(36).slice(2, 10);

export function buildBulkEtag(revision: number): string {
  // A process can restart without the revision moving (it starts at 0 and is
  // bumped by boot work), so `rev-N` alone can collide with the previous
  // process. That collision is not harmless: nginx revalidates with
  // proxy_cache_revalidate and the app answers 304, so the edge keeps serving
  // the body from BEFORE the deploy until the next revision bump — this was
  // observed locally as a stale payload surviving a rebuild. The per-boot id
  // makes every restart a new validator; returning visitors then get one full
  // body and the current data.
  return `W/"rev-${revision}-${BOOT_ID}"`;
}

// Pure If-None-Match decision for the /api/data 304 path (unit-tested).
export function isBulkFresh(ifNoneMatch: unknown, etag: string): boolean {
  if (typeof ifNoneMatch !== "string") return false;
  const token = ifNoneMatch.trim();
  return token === etag || token === "*";
}

// First-paint slice for GET /api/data?lite=1. Pure function (unit-tested).
// Keeps every table the home first paint reads; drops the heavy
// admin/archive tables (media library, finished-game archives, feature-game
// drafts, admin inbox, movement history, lifecycle diagnostics); trims news
// to the newest LITE_NEWS_LIMIT FULL items — bodies intact so news detail
// pages keep working for anything reachable from the first paint.
export const LITE_NEWS_LIMIT = 60;

const LITE_DROPPED_TABLES = new Set([
  "media_files",
  "football_Finished_Games",
  "futsal_Finished_Games",
  "football_Now_Games",
  "futsal_Now_Games",
  "Feature_Games",
  "football_Feature_Games",
  "futsal_Feature_Games",
  "submissions",
  "playerMovements",
  "lifecycleEvents",
  "lifecycleReasons",
]);

// Hero slides may point at news older than the lite news slice (newest 60).
// Copy the referenced entity's display metadata onto the slide so the slider
// never falls back to viewCount 0 for curated slides outside the slice.
function enrichHeroSlidesWithSourceMeta(slides: any[], src: any): any[] {
  const tables: Record<string, any[]> = {
    news: Array.isArray(src.news) ? src.news : [],
    transfer: Array.isArray(src.transfers) ? src.transfers : [],
    legionnaire: Array.isArray(src.legionnaires) ? src.legionnaires : [],
    image: Array.isArray(src.images) ? src.images : [],
  };
  return slides.map((slide: any) => {
    if (!slide || typeof slide !== "object") return slide;
    const sourceType = String(slide.sourceType ?? slide.source_type ?? "");
    const sourceId = slide.sourceId ?? slide.source_id;
    if (!sourceId) return slide;
    const list = tables[sourceType];
    if (!list) return slide;
    const source = list.find((row: any) => row && String(row.id) === String(sourceId));
    if (!source) return slide;
    const out = { ...slide };
    out.sourceViewCount = source.viewCount || 0;
    if (sourceType === "news") {
      out.sourceCreatedAt = source.createdAt || source.created_at || "";
      out.sourceCategory = source.category || "";
    } else if (sourceType === "transfer") {
      out.sourceCreatedAt = source.createdAt || source.created_at || (source.date ? `${source.date}T12:00:00.000Z` : "");
      out.sourceCategory = "transfers";
    } else if (sourceType === "legionnaire") {
      out.sourceCreatedAt = source.createdAt || source.created_at || "";
      out.sourceCategory = "legionnaires";
    } else if (sourceType === "image") {
      out.sourceCreatedAt = source.createdAt || source.created_at || "";
      out.sourceCategory = "gallery";
    }
    return out;
  });
}

export function buildLitePayload(db: any): any {
  const src = db || {};
  const lite: any = {};
  for (const key of Object.keys(src)) {
    if (!LITE_DROPPED_TABLES.has(key)) lite[key] = src[key];
  }
  const news = Array.isArray(src.news) ? src.news : [];
  lite.news = sortNewsNewestFirst(news).slice(0, LITE_NEWS_LIMIT);
  if (Array.isArray(src.heroSlides)) {
    lite.heroSlides = enrichHeroSlidesWithSourceMeta(src.heroSlides, src);
  }
  // Two fields are only ever read on a detail surface that already fetches
  // the entity itself, yet they were 55% of the public body (measured
  // 2026-11-27: ratingsHistory 1.95MB of 6.09MB raw, lineups+events 1.6MB):
  //  - player.ratingsHistory: PlayerDetailPage reads it from
  //    /api/detail/player/:id; the only other reader is the two-player
  //    comparison dialog, which now fetches those two players on open.
  //  - match.lineups / match.events: MatchDetailPage reads them from
  //    /api/detail/match/:id; the home pitch widget fetches the one match it
  //    shows. `hasLineups` keeps its "this match has a XI" indicator working.
  lite.players = Array.isArray(src.players)
    ? src.players.map((p: any) => {
        if (!p || typeof p !== "object" || !("ratingsHistory" in p)) return p;
        const { ratingsHistory, ...rest } = p;
        return rest;
      })
    : src.players;
  lite.matches = Array.isArray(src.matches)
    ? src.matches.map((m: any) => {
        if (!m || typeof m !== "object") return m;
        const { lineups, events, ...rest } = m;
        return {
          ...rest,
          hasLineups:
            (lineups?.home?.length || 0) + (lineups?.away?.length || 0) > 0,
        };
      })
    : src.matches;
  return lite;
}

export function snapshotDB(): any {
  return JSON.parse(JSON.stringify(db));
}

export function restoreDB(snapshot: any) {
  db = snapshot;
  bumpDataRevision();
  logMessage("warn", "general", "وضعیت دیتابیس به حالت قبل بازگردانده شد.");
}
