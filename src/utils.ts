/**
 * Returns a robust image URL, proxying third-party assets (like Varzesh3)
 * to bypass referrer blocks and hotlinking prevention in iframe environments.
 */
import { resolveTeamLeague, resolveTeam, normalizeLeagueKey } from "./shared/teamMatch";
import {
  collectRecordedTeamMatches,
  isRatingEligible,
  ratingAverage,
  totalRecordedMatchesForTeam,
  type RecordedTeamMatchCounts,
} from "./shared/ratingEligibility";

export const getSafeImageUrl = (url: string): string => {
  if (!url) {
    return "https://images.unsplash.com/photo-1508098682722-e99c43a406b2?auto=format&fit=crop&q=80&w=800";
  }
  
  // If it's a relative URL or already a proxied URL, keep it as is
  if (url.startsWith("/") || url.startsWith("./") || url.startsWith("../")) {
    return url;
  }

  // Route any Varzesh3 or external scraper images through our local proxy
  if (url.includes("varzesh3.com") || url.includes("varzesh") || url.includes("livescore")) {
    return `/api/image-proxy?url=${encodeURIComponent(url)}`;
  }

  return url;
};

/**
 * Returns loaded database coaches from window global
 */

const APP_DATA_TTL_MS = 120_000;
let appDataCache: { data: any; ts: number } | null = null;
let appDataInFlight: Promise<any> | null = null;

/**
 * Full /api/data payload (4.53MB gzip, measured 2026-11-26) with a 120s
 * in-memory cache and single-flight dedup. Admin-only now: public boot and
 * polling use fetchLiteCachedAppData (723KB), which carries every key the
 * public pages read.
 *
 * `noStore` is for admin refreshes — the browser is allowed a short max-age on
 * this body, and "I just saved, show me the result" is exactly when that copy
 * is wrong. (The edge cache ignores Cache-Control entirely; this only governs
 * the browser.)
 */
export const fetchCachedAppData = (opts?: { noStore?: boolean }): Promise<any> => {
  const now = Date.now();
  if (!opts?.noStore && appDataCache && now - appDataCache.ts < APP_DATA_TTL_MS) {
    return Promise.resolve(appDataCache.data);
  }
  if (appDataInFlight) return appDataInFlight;
  appDataInFlight = fetch("/api/data", opts?.noStore ? { cache: "no-store" } : undefined)
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data) appDataCache = { data, ts: Date.now() };
      return data;
    })
    .finally(() => {
      appDataInFlight = null;
    });
  return appDataInFlight;
};

let liteCache: { data: any; ts: number } | null = null;
let liteInFlight: Promise<any> | null = null;

/**
 * Public boot + poll slice: same 120s cache as the full payload, on a body
 * 6.5x smaller (723,668 B vs 4,749,306 B on the wire, measured 2026-11-26).
 *
 * Boot used to fetch BOTH this slice and the full payload (5.22MB per visit),
 * and the poller pulled the full payload every cycle, even though 70% of that
 * body is news text only a detail page reads — and NewsDetailPage fetches the
 * body from /api/detail/news/:id anyway. The slice carries every key the
 * public appliers read (see applyLiteData and bulk-lite.test.ts).
 */
export const fetchLiteCachedAppData = (): Promise<any> => {
  const now = Date.now();
  if (liteCache && now - liteCache.ts < APP_DATA_TTL_MS) return Promise.resolve(liteCache.data);
  if (liteInFlight) return liteInFlight;
  liteInFlight = fetch("/api/data?lite=1")
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data) liteCache = { data, ts: Date.now() };
      return data;
    })
    .finally(() => {
      liteInFlight = null;
    });
  return liteInFlight;
};

/**
 * Exponential backoff for the quiet poller: base, 2x, 4x, ... capped at
 * POLL_BACKOFF_CAP_MS. Pure function (unit-tested); the hook keeps the
 * consecutive-failure counter in a ref so effect re-runs don't reset it.
 */
export const POLL_BACKOFF_CAP_MS = 300_000;

export const nextPollDelayMs = (baseMs: number, consecutiveFailures: number): number => {
  const fails = Math.min(Math.max(Math.floor(consecutiveFailures) || 0, 0), 8);
  return Math.min(baseMs * 2 ** fails, POLL_BACKOFF_CAP_MS);
};

/**
 * Invalidates the 120s in-memory /api/data cache so the next fetch is fresh.
 * Must be called after any admin mutation before refreshing the UI.
 */
export const invalidateAppDataCache = (): void => {
  appDataCache = null;
  appDataInFlight = null;
  liteCache = null;
  liteInFlight = null;
};

/**
 * Reference-identity freshness gate for applyFetchedData.
 * fetchCachedAppData returns the SAME object while its TTL holds; re-applying
 * it would rerun the synchronous recompute + ~20 setStates + a full-tree
 * re-render with identical values (every 10s poll on home/live). Skip unless
 * the payload is a genuinely new object. Wall-clock-derived fields (e.g. the
 * "day+N" date resolution) freeze for at most one TTL window on skip and
 * self-heal at the next fresh fetch.
 */
export function isFreshPayload(data: unknown, lastApplied: unknown): boolean {
  return !!data && data !== lastApplied;
}

/**
 * Returns loaded database teams from window global
 */
export const getDbTeams = (): any[] => {
  return (window as any).db_teams || [];
};

/**
 * Returns loaded database players from window global
 */
export const getDbPlayers = (): any[] => {
  return (window as any).db_players || [];
};

export const getDbCoaches = (): any[] => {
  return (window as any).db_coaches || [];
};

/**
 * Checks if a team exists in the current database
 */
export const isTeamInDb = (teamIdentifier: string): boolean => {
  if (!teamIdentifier) return false;
  const teams = getDbTeams();
  return teams.some(t => 
    t.id?.toString() === teamIdentifier?.toString() || 
    (t.name && teamIdentifier && normalizePersianString(t.name) === normalizePersianString(teamIdentifier)) || 
    (t.name && teamIdentifier && t.name.includes(teamIdentifier)) || 
    (t.name && teamIdentifier && teamIdentifier.includes(t.name))
  );
};

/**
 * Checks if a player exists in the current database
 */
export const isPlayerInDb = (playerIdentifier: string): boolean => {
  if (!playerIdentifier) return false;
  const players = getDbPlayers();
  return players.some(p => 
    p.id?.toString() === playerIdentifier?.toString() || 
    p.name === playerIdentifier || 
    (p.name && playerIdentifier && p.name.includes(playerIdentifier)) || 
    (p.name && playerIdentifier && playerIdentifier.includes(p.name))
  );
};

// Display helper for numeric/statistical values: always Latin digits.
// Persian surrounding text stays Persian; only the digit glyphs are normalized.
// Use this for every number rendered in the UI (scores, ratings, minutes,
// counts, standings, pagination, admin figures) instead of formatStatNumber.
export function formatStatNumber(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return "";
  return toEnglishDigits(String(value));
}

// Compact view counter: exact number under 1000, then K for thousands and M
// for millions. One decimal, truncated (never rounded up: 1499 → 1.4K,
// 1532 → 1.5K). Trailing ".0" is dropped (2000 → 2K). Latin digits + ASCII K/M.
export function formatCompactViews(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return "";
  const n = Number(toEnglishDigits(String(value)));
  if (!Number.isFinite(n) || n < 1000) return formatStatNumber(value);
  const divisor = n >= 1_000_000 ? 1_000_000 : 1000;
  const suffix = n >= 1_000_000 ? "M" : "K";
  const tenths = Math.floor((n / divisor) * 10);
  const text = (tenths / 10).toFixed(1).replace(/\.0$/, "");
  return `${text}${suffix}`;
}

// Market-value rank among ALL players (every league, no filter): competition
// ranking over finite marketValue.value entries (1,2,2,4 on ties). Returns
// null when the player has no value or nobody else has one — callers render
// no rank badge in that case. Pure function (unit-tested).
export function marketValueRank(players: any[], value: number | string | null | undefined): number | null {
  // Number(null) === 0: reject nullish/empty BEFORE coercion, or untracked
  // players would rank as zero-valued instead of unranked.
  if (value === null || value === undefined || value === "") return null;
  const v = Number(value);
  if (!Number.isFinite(v)) return null;
  const vals = (Array.isArray(players) ? players : [])
    .map((p: any) => Number(p?.marketValue?.value))
    .filter((x: number) => Number.isFinite(x));
  if (vals.length === 0) return null;
  return vals.filter((x: number) => x > v).length + 1;
}

// Market value display: raw toman in, plain billions number out ("55",
// "1.5", "36.9"). Storage stays raw toman everywhere (server recalc,
// history, market sums); conversion happens ONLY here and in the admin
// form. The unit ("میلیارد تومان") is Persian prose rendered in JSX, never
// part of this Latin-digit string.
//
// Rounding policy: at most ONE decimal, always rounded UP (never down), and
// whole numbers stay whole — 50.03 → 50.1, 50.0 → 50, 36.87 → 36.9.
// Hundredths are never shown. The 1e-9 nudge absorbs binary-float dust so an
// exact 50.1 does not overshoot to 50.2; it is still smaller than the
// smallest real step (1 toman = 1e-8 tenths), so it cannot hide a real value.
export function formatBillionToman(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return "";
  const n = Number(toEnglishDigits(String(value)));
  if (!Number.isFinite(n)) return "";
  const tenths = Math.ceil((n / 1_000_000_000) * 10 - 1e-9);
  if (!Number.isFinite(tenths)) return "";
  return formatStatNumber(String(tenths / 10));
}

// Presentation-layer Jalali date: standard Gregorian storage in, "1405/07/01"
// with Latin digits out (matches the site-wide numeric convention).
// Safe fallback: empty/bad input renders the original string, never throws.
export function formatJalaliDate(value: string | null | undefined): string {
  if (value === null || value === undefined) return "";
  const raw = String(value).trim();
  if (!raw) return "";
  const firstToken = raw.split(/[T ]/)[0];
  if (!/^\d{4}-\d{1,2}-\d{1,2}$/.test(firstToken)) return raw;
  const out = convertGregorianToShamsiNumeric(firstToken);
  if (!out || out === firstToken || !/^\d{4}\/\d{2}\/\d{2}$/.test(out)) return raw;
  return out;
}

// Convert Persian and Arabic numbers to normal English numbers
export function toEnglishDigits(str: string): string {
  if (!str) return "";
  return String(str).replace(/[۰-۹\u0660-\u0669]/g, (d) => {
    return String("۰۱۲۳۴۵۶۷۸۹".indexOf(d) !== -1 
      ? "۰۱۲۳۴۵۶۷۸۹".indexOf(d) 
      : "٠١٢٣٤٥٦٧٨٩".indexOf(d));
  });
}

export function normalizePersianString(str: string): string {
  if (!str) return "";
  return String(str)
    .trim()
    .replace(/[\u200B-\u200D\uFEFF]/g, "") // remove zero-width spaces
    .replace(/[\s\t]+/g, " ")             // normalize multiple spaces to single space
    .replace(/‏/g, "")                    // remove right-to-left mark
    .replace(/ي/g, "ی")                   // Arabic Ye to Persian Ye
    .replace(/ك/g, "ک")                   // Arabic Ke to Persian Ke
    .replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))) // Persian digits to English
    .replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))) // Arabic digits to English
    .toLowerCase();
}

/**
 * Builds the set of keywords used to match news for a person (player or coach).
 * Given a full name like "مهدی رضایی" it returns:
 *   ["مهدی رضایی", "مهدی_رضایی", "رضایی"]
 * (full name with space, full name with underscore, and the last name.)
 */
export function buildPersonNewsKeywords(name: string): string[] {
  const parts = normalizePersianString(name).split(" ").filter(Boolean);
  if (parts.length === 0) return [];
  const full = parts.join(" ");
  const keys: string[] = [];
  keys.push(full);
  keys.push(full.replace(/ /g, "_"));
  if (parts.length > 1) {
    keys.push(parts[parts.length - 1]);
  }
  return Array.from(new Set(keys));
}

/**
 * Normalizes a single news tag so that " #مهدی رضایی " / "#مهدی_رضایی" all
 * become comparable: strips a leading # and turns underscores into spaces.
 */
export function normalizeNewsTag(tag: string): string {
  return normalizePersianString(tag).replace(/^#/, "").replace(/_/g, " ");
}

/**
 * Returns true when a news item relates to the given person (player/coach),
 * matching against its tags (by the person-specific keyword variants) and,
 * as a fallback, against the article title/summary/content.
 */
export function matchesPersonNews(newsItem: any, name: string): boolean {
  if (!newsItem || !name) return false;
  const keys = buildPersonNewsKeywords(name);
  if (keys.length === 0) return false;
  const tags = (newsItem.tags || []).map(normalizeNewsTag);
  const matchedByTag = tags.some((t: string) => keys.some((k: string) => t && (t === k || t.includes(k))));
  if (matchedByTag) return true;
  const text = normalizePersianString(`${newsItem.title || ""} ${newsItem.summary || ""} ${newsItem.content || ""}`);
  return keys.some((k: string) => text.includes(k));
}

/**
 * Recalculates team standings, individual player stats, and historical ratings dynamically
 * from finished and live games in the matches array.
 */
export function computeDynamicAppletStats(
  rawMatches: any[],
  rawTeams: any[],
  rawPlayers: any[],
  persistedStandings?: Record<string, any[]>,
  persistedStats?: Record<string, any>,
  persistedRecordedTeamMatches?: RecordedTeamMatchCounts | null
): {
  processedMatches: any[];
  processedTeams: any[];
  processedPlayers: any[];
  processedStats: Record<string, any>;
  processedStandings: Record<string, any[]>;
} {
  const now = new Date();

  // 1. DYNAMIC MATCH STATUS CALCULATOR
  const processedMatches = rawMatches.map((match: any) => {
    // Preserve manual status overrides by Admin to avoid resetting manual finishes
    if (match.status === "finished") {
      return match;
    }
    // Determine status and minutes based on real-world system clock
    if (match.date && match.time) {
      try {
        const parts = match.date.split("-");
        if (parts.length === 3) {
          const yr = parseInt(parts[0], 10);
          const mo = parseInt(parts[1], 10) - 1;
          const dy = parseInt(parts[2], 10);

          const timeClean = toEnglishDigits(match.time || "18:00");
          const tParts = timeClean.split(":");
          // A 00:xx kick-off is midnight, not a missing hour: only an
          // unparsable hour should fall back to 18.
          const hr = parseInt(tParts[0], 10);
          const mn = parseInt(tParts[1], 10);
          const safeHr = Number.isNaN(hr) ? 18 : hr;
          const safeMn = Number.isNaN(mn) ? 0 : mn;

          const matchDateObj = new Date(yr, mo, dy, safeHr, safeMn, 0, 0);
          const elapsedMs = now.getTime() - matchDateObj.getTime();

          if (elapsedMs < 0) {
            // Future game
            return {
              ...match,
              status: "not-started",
              scoreHome: 0,
              scoreAway: 0
            };
          } else if (elapsedMs < 110 * 60 * 1000) {
            // Live game - drive status by the clock, but respect a minute the
            // admin has already set/stored (e.g. manually entering 46, or the
            // live console's running clock). Only derive the minute from the
            // match start time when no stored minute exists yet.
            const elapsedMins = Math.floor(elapsedMs / (60 * 1000)) || 1;
            const hasStoredMinute =
              match.minutes !== undefined &&
              match.minutes !== null &&
              match.minutes !== "";
            const effectiveMinute = hasStoredMinute
              ? match.minutes
              : String(elapsedMins);

            const scHome = match.scoreHome ?? 0;
            const scAway = match.scoreAway ?? 0;

            return {
              ...match,
              status: "live",
              minutes: effectiveMinute,
              scoreHome: scHome,
              scoreAway: scAway
            };
          } else {
            // Finished game
            return {
              ...match,
              status: "finished"
            };
          }
        }
      } catch (err) {
        console.error("Error computing dynamic status for match", match.id, err);
      }
    }
    return match;
  });

  // 2. Map Teams directly from the Server-supplied data (preserves all server recalculations)
  const processedTeams = rawTeams.map((t: any) => {
    const statsObj = t.stats || {};
    return {
      ...t,
      stats: {
        played: parseInt(statsObj.played) || 0,
        won: parseInt(statsObj.won) || 0,
        drawn: parseInt(statsObj.drawn) || 0,
        lost: parseInt(statsObj.lost) || 0,
        goalsFor: parseInt(statsObj.goalsFor) || 0,
        goalsAgainst: parseInt(statsObj.goalsAgainst) || 0,
        points: parseInt(statsObj.points) || 0,
        rank: parseInt(statsObj.rank) || 0
      },
      recentForm: t.recentForm || []
    };
  });

  // 3. Map Players directly from server values, using seasonStats directly to avoid matching-discrepancy double-addition loops
  const processedPlayers = rawPlayers.map((p: any) => {
    const sStats = p.seasonStats || {};
    return {
      ...p,
      baseGoals: p.baseGoals !== undefined ? p.baseGoals : (sStats.goals || 0),
      baseAssists: p.baseAssists !== undefined ? p.baseAssists : (sStats.assists || 0),
      baseMatches: p.baseMatches !== undefined ? p.baseMatches : (sStats.matches || 0),
      baseCleanSheets: p.baseCleanSheets !== undefined ? p.baseCleanSheets : (sStats.cleanSheets || 0),
      baseYellowCards: p.baseYellowCards !== undefined ? p.baseYellowCards : (sStats.yellowCards || 0),
      baseRedCards: p.baseRedCards !== undefined ? p.baseRedCards : (sStats.redCards || 0),
      seasonStats: {
        matches: parseInt(sStats.matches) || 0,
        goals: parseInt(sStats.goals) || 0,
        assists: parseInt(sStats.assists) || 0,
        cleanSheets: parseInt(sStats.cleanSheets) || 0,
        yellowCards: parseInt(sStats.yellowCards) || 0,
        redCards: parseInt(sStats.redCards) || 0,
        minutes: parseInt(sStats.minutes) || 0,
        mvps: parseInt(sStats.mvps) || 0,
        averageRating: parseFloat(sStats.averageRating ?? p.averageRating) || null,
        // Server-computed TF rating (stats.ts recalc). Must pass through:
        // dropping it here blanks every consumer of processed players.
        tfRating: sStats.tfRating != null ? parseFloat(sStats.tfRating) : null
      },
      leagueStats: p.leagueStats || sStats.leagueStats || { 
        matches: p.baseMatches || 0, 
        goals: p.baseGoals || 0, 
        assists: p.baseAssists || 0, 
        cleanSheets: p.baseCleanSheets || 0, 
        yellowCards: p.baseYellowCards || 0, 
        redCards: p.baseRedCards || 0,
        minutes: (p.baseMatches || 0) * 90,
        mvps: 0,
        averageRating: p.rating != null ? parseFloat(p.rating) : null
      },
      cupStats: p.cupStats || sStats.cupStats || { 
        matches: 0, 
        goals: 0, 
        assists: 0, 
        cleanSheets: 0, 
        yellowCards: 0, 
        redCards: 0,
        minutes: 0,
        mvps: 0,
        averageRating: null
      },
      ratingsHistory: p.ratingsHistory || [],
      averageRating: p.averageRating != null ? parseFloat(p.averageRating) : null
    };
  });

  // Team league comes from the record's divisionKey (resolveTeamLeague).
  // The old id/name keyword lists were removed: every real team carries a
  // divisionKey, and keywords misclassified overlapping names. Unresolvable
  // references use the documented "pro-league" default (see teamMatch.ts).
  const getTeamLeague = (teamId: string, teamName?: string): string => {
    const resolvedLeague = resolveTeamLeague(processedTeams, teamId, teamName);
    if (resolvedLeague) {
      return resolvedLeague;
    }
    return "pro-league";
  };

  // 4. Standings are parsed from persistedStandings, or fall back to calculating them
  const leagues = ["pro-league", "league-1", "league-2", "league-2-group-a", "league-2-group-b", "futsal"];
  const processedStandings: Record<string, any[]> = {};

  leagues.forEach((l) => {
    if (persistedStandings && persistedStandings[l] && persistedStandings[l].length > 0) {
      processedStandings[l] = persistedStandings[l];
    } else {
      const leagueTeams = processedTeams.filter((t: any) => {
        const teamAssignedLeague = getTeamLeague(t.id, t.name);
        if (teamAssignedLeague === "league-2") {
          return l === "league-2-group-a";
        }
        return teamAssignedLeague === l;
      });
      const sorted = [...leagueTeams].sort((a: any, b: any) => {
        const gdA = a.stats.goalsFor - a.stats.goalsAgainst;
        const gdB = b.stats.goalsFor - b.stats.goalsAgainst;
        if (b.stats.points !== a.stats.points) return b.stats.points - a.stats.points;
        if (gdB !== gdA) return gdB - gdA;
        return b.stats.goalsFor - a.stats.goalsFor;
      });

      processedStandings[l] = sorted.map((t: any, idx: number) => ({
        rank: idx + 1,
        team: t.name,
        played: t.stats.played,
        won: t.stats.won,
        drawn: t.stats.drawn,
        lost: t.stats.lost,
        goalsFor: t.stats.goalsFor,
        goalsAgainst: t.stats.goalsAgainst,
        goalDifference: t.stats.goalsFor - t.stats.goalsAgainst,
        points: t.stats.points
      }));
    }
  });

  // Denominator of the two-thirds rating rule. The lite slice has no match
  // lineups, so the server-derived map (built from full matches before
  // stripping) is preferred; otherwise derive it from matches that still
  // carry lineups (full payload / tests).
  const hasRecordedMap =
    !!persistedRecordedTeamMatches &&
    (Object.keys(persistedRecordedTeamMatches.league || {}).length > 0 ||
      Object.keys(persistedRecordedTeamMatches.cup || {}).length > 0);
  const recordedTeamMatches = hasRecordedMap
    ? (persistedRecordedTeamMatches as RecordedTeamMatchCounts)
    : collectRecordedTeamMatches(processedMatches, processedTeams);

  // 5. Individual Stats tables
  const processedStats: Record<string, any> = {};
  const statsLeagues = ["pro-league", "league-1", "league-2", "hazfi-cup", "futsal"];

  statsLeagues.forEach((leagueKey) => {
    let statsObj: any;

    // Dynamic calculation from cleanly mapped player seasonStats
    let eligiblePlayers: any[];

    if (leagueKey === "hazfi-cup") {
      eligiblePlayers = processedPlayers.filter((p: any) => {
        const cStats = p.cupStats || {};
        return (
          cStats.goals > 0 ||
          cStats.assists > 0 ||
          cStats.cleanSheets > 0 ||
          cStats.averageRating > 0 ||
          Number(cStats.ratingCount) > 0
        );
      });
    } else {
      eligiblePlayers = processedPlayers.filter((p: any) => normalizeLeagueKey(getTeamLeague(p.teamId, p.teamName)) === leagueKey);
    }
    
    const scorers = [...eligiblePlayers]
      .map((p: any) => {
        const goals = leagueKey === "hazfi-cup" ? (p.cupStats?.goals || 0) : (p.leagueStats?.goals || 0);
        return { p, goals };
      })
      .filter((item: any) => item.goals > 0)
      .sort((a, b) => b.goals - a.goals)
      .map((item: any, idx) => ({
        rank: idx + 1,
        id: item.p.id,
        name: item.p.name,
        team: item.p.teamName,
        goals: item.goals,
        penalties: 0
      }));

    const assists = [...eligiblePlayers]
      .map((p: any) => {
        const assists = leagueKey === "hazfi-cup" ? (p.cupStats?.assists || 0) : (p.leagueStats?.assists || 0);
        return { p, assists };
      })
      .filter((item: any) => item.assists > 0)
      .sort((a, b) => b.assists - a.assists)
      .map((item: any, idx) => ({
        rank: idx + 1,
        id: item.p.id,
        name: item.p.name,
        team: item.p.teamName,
        assists: item.assists
      }));

    const cleansheets = [...eligiblePlayers]
      .map((p: any) => {
        const cleanSheets = leagueKey === "hazfi-cup" ? (p.cupStats?.cleanSheets || 0) : (p.leagueStats?.cleanSheets || 0);
        return { p, cleanSheets };
      })
      .filter((item: any) => item.p.position?.includes("دروازه") && item.cleanSheets > 0)
      .sort((a, b) => b.cleanSheets - a.cleanSheets)
      .map((item: any, idx) => ({
        rank: idx + 1,
        id: item.p.id,
        name: item.p.name,
        team: item.p.teamName,
        cleanSheets: item.cleanSheets
      }));

    // Single source of truth for the ratings rank: the server leaderboard
    // (shared two-thirds rule applied there). The homepage widget renders the
    // very same array, so the two surfaces can never disagree.
    const serverRatings = (persistedStats && persistedStats[leagueKey] && Array.isArray(persistedStats[leagueKey].ratings))
      ? persistedStats[leagueKey].ratings
      : null;

    // Local fallback mirrors the server two-thirds rule (ratingEligibility):
    // a player must have played at least two thirds of their team's recorded
    // matches and own at least one valid rating. The all-time server map is
    // summed across seasons to mirror the all-time player aggregates.
    const isCupKey = leagueKey === "hazfi-cup";
    const ratings = serverRatings && serverRatings.length > 0
      ? serverRatings.map((r: any, idx: number) => ({ ...r, rank: idx + 1 }))
      : [...eligiblePlayers]
          .map((p: any) => {
            const split = isCupKey ? (p.cupStats || {}) : (p.leagueStats || {});
            const ratingCount = Number(split.ratingCount) || 0;
            const ratingSum = Number(split.ratingSum);
            const raw = Number.isFinite(ratingSum) ? ratingAverage(ratingSum, ratingCount) : null;
            const fallback =
              raw == null && split.averageRating != null && Number(split.averageRating) > 0
                ? Number(split.averageRating)
                : null;
            const effective = raw ?? fallback;
            const team = resolveTeam(processedTeams, p.teamId || p.teamName);
            return {
              p,
              rating: effective != null && effective > 0 ? parseFloat(effective.toFixed(1)) : null,
              appearances: Number(split.matches) || 0,
              ratingCount,
              recordedTeamMatches: totalRecordedMatchesForTeam(
                recordedTeamMatches,
                team,
                isCupKey ? "cup" : "league"
              ),
            };
          })
          .filter(
            (item: any): item is { p: any; rating: number; appearances: number; ratingCount: number; recordedTeamMatches: number } =>
              item.rating != null &&
              item.rating > 0 &&
              isRatingEligible({
                appearances: item.appearances,
                ratingCount: item.ratingCount,
                recordedTeamMatches: item.recordedTeamMatches,
              })
          )
          .sort((a, b) => b.rating - a.rating || b.ratingCount - a.ratingCount)
          .map((item, idx) => ({
            rank: idx + 1,
            id: item.p.id,
            name: item.p.name,
            team: item.p.teamName,
            rating: item.rating,
            matches: item.appearances,
            ratedGames: item.ratingCount
          }));

    // Ratings may be the ONLY populated leaderboard (e.g. a season with no
    // goals/assists/cleansheets yet): include them in the availability gate
    // so a server-sourced ratings array is never dropped.
    if (scorers.length > 0 || assists.length > 0 || cleansheets.length > 0 || ratings.length > 0) {
      statsObj = { scorers, assists, cleansheets, ratings };
    } else if (persistedStats && persistedStats[leagueKey]) {
      // Deep clone to safely manipulate it without changing the reference
      statsObj = JSON.parse(JSON.stringify(persistedStats[leagueKey]));
    } else {
      statsObj = { scorers: [], assists: [], cleansheets: [], ratings: [] };
    }

    // Now, absolutely guarantee everything is sorted and correctly ranked!
    if (statsObj) {
      if (statsObj.scorers && Array.isArray(statsObj.scorers)) {
        statsObj.scorers = [...statsObj.scorers]
          .sort((a: any, b: any) => (Number(b.goals) || 0) - (Number(a.goals) || 0))
          .map((item: any, idx: number) => ({
            ...item,
            rank: idx + 1
          }));
      }
      if (statsObj.assists && Array.isArray(statsObj.assists)) {
        statsObj.assists = [...statsObj.assists]
          .sort((a: any, b: any) => (Number(b.assists) || 0) - (Number(a.assists) || 0))
          .map((item: any, idx: number) => ({
            ...item,
            rank: idx + 1
          }));
      }
      if (statsObj.cleansheets && Array.isArray(statsObj.cleansheets)) {
        statsObj.cleansheets = [...statsObj.cleansheets]
          .sort((a: any, b: any) => {
            const valA = a.cleanSheets !== undefined ? a.cleanSheets : (a.cleansheets !== undefined ? a.cleansheets : (a.clean_sheets || 0));
            const valB = b.cleanSheets !== undefined ? b.cleanSheets : (b.cleansheets !== undefined ? b.cleansheets : (b.clean_sheets || 0));
            return (Number(valB) || 0) - (Number(valA) || 0);
          })
          .map((item: any, idx: number) => ({
            ...item,
            rank: idx + 1
          }));
      }
      if (statsObj.ratings && Array.isArray(statsObj.ratings)) {
        statsObj.ratings = [...statsObj.ratings]
          .sort((a: any, b: any) => {
            const valA = a.rating ?? a.averageRating ?? null;
            const valB = b.rating ?? b.averageRating ?? null;
            if (valA == null && valB == null) return 0;
            if (valA == null) return 1;
            if (valB == null) return -1;
            return Number(valB) - Number(valA);
          })
          .map((item: any, idx: number) => ({
            ...item,
            rank: idx + 1
          }));
      }
    }

    processedStats[leagueKey] = statsObj;
  });

  return {
    processedMatches,
    processedTeams,
    processedPlayers,
    processedStats,
    processedStandings
  };
}

/**
 * Parsers a Gregorian date string (YYYY-MM-DD or similar) and evaluates its relative relationship
 * to the current system clock on-the-fly in Persian terms.
 */
export function getRelativeDateLabel(dateStr: string): string {
  if (!dateStr) return "نامعلوم";
  try {
    const parts = dateStr.trim().split("-");
    if (parts.length !== 3) return dateStr;
    const yr = parseInt(parts[0], 10);
    const mo = parseInt(parts[1], 10) - 1;
    const dy = parseInt(parts[2], 10);

    const todayObj = new Date();
    todayObj.setHours(0, 0, 0, 0);

    const targetObj = new Date(yr, mo, dy);
    targetObj.setHours(0, 0, 0, 0);

    const diffTime = targetObj.getTime() - todayObj.getTime();
    const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays === 0) return "امروز";
    if (diffDays === 1) return "فردا";
    if (diffDays === 2) return "2 روز بعد";
    if (diffDays === -1) return "دیروز";
    if (diffDays === -2) return "2 روز قبل";
    
    if (diffDays > 2 && diffDays <= 7) return `${formatStatNumber(diffDays)} روز بعد`;
    if (diffDays < -2 && diffDays >= -7) return `${formatStatNumber(Math.abs(diffDays))} روز قبل`;
    if (diffDays > 7) return "پیش‌رو";
    return "بایگانی گذشته";
  } catch (err) {
    return dateStr;
  }
}

/**
 * Returns a Persian relative time label (e.g. "34 دقیقه پیش", "2 روز پیش") for an ISO timestamp.
 * Numbers are Latin digits; surrounding words stay Persian.
 */
export function getTimeAgoPersian(iso?: string | null): string {
  if (!iso) return "";
  const ts = new Date(iso).getTime();
  if (isNaN(ts)) return "";
  const diff = Date.now() - ts;
  if (diff < 60 * 1000) return "لحظاتی پیش";
  const mins = Math.floor(diff / (60 * 1000));
  if (mins < 60) return `${formatStatNumber(mins)} دقیقه پیش`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${formatStatNumber(hours)} ساعت پیش`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "دیروز";
  if (days < 30) return `${formatStatNumber(days)} روز پیش`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${formatStatNumber(months)} ماه پیش`;
  return `${formatStatNumber(Math.floor(months / 12))} سال پیش`;
}

/**
 * Converts a Gregorian date string (YYYY-MM-DD) into Jalali / Shamsi format.
 * E.g., "2026-06-06" -> "16 خرداد 1405"
 */
export function convertGregorianToShamsi(dateStr: string): string {
  if (!dateStr) return "";
  try {
    const parts = dateStr.split("-");
    if (parts.length !== 3) return dateStr;
    const gy = parseInt(parts[0], 10);
    const gm = parseInt(parts[1], 10) - 1;
    const gd = parseInt(parts[2], 10);

    const dateObj = new Date(gy, gm, gd);
    // Use native JavaScript Intl with Jalali (persian) calendar for 100% accurate conversion
    const shamsiStr = new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-latn", {
      day: "numeric",
      month: "long",
      year: "numeric"
    }).format(dateObj);
    return shamsiStr;
  } catch (err) {
    return dateStr;
  }
}

/**
 * Converts a Jalali / Shamsi date string (YYYY/MM/DD or YYYY-MM-DD) into standard Gregorian YYYY-MM-DD.
 */
export function convertShamsiToGregorian(shamsiStr: string): string {
  if (!shamsiStr) return "";
  try {
    const clean = toEnglishDigits(shamsiStr).trim();
    // Support split by slash or dash
    const parts = clean.split(/[\/\-]/);
    if (parts.length !== 3) return shamsiStr;
    const jy = parseInt(parts[0], 10);
    const jm = parseInt(parts[1], 10);
    const jd = parseInt(parts[2], 10);

    const jy_epoch = jy - 979;
    let j_days = 365 * jy_epoch + Math.floor(jy_epoch / 33) * 8 + Math.floor(((jy_epoch % 33) + 3) / 4);
    
    for (let i = 0; i < jm - 1; ++i) {
      if (i < 6) j_days += 31;
      else j_days += 30;
    }
    j_days += jd - 1;

    const g_days = j_days + 79;
    let gy = 1600 + 400 * Math.floor(g_days / 146097);
    let rem = g_days % 146097;

    let leap = 1;
    if (rem >= 36525) {
      rem -= 1;
      gy += 100 * Math.floor(rem / 36524);
      rem = rem % 36524;
      if (rem >= 365) {
        rem += 1;
      } else {
        leap = 0;
      }
    }

    gy += 4 * Math.floor(rem / 1461);
    rem = rem % 1461;

    if (rem >= 366) {
      leap = 0;
      rem -= 1;
      gy += Math.floor(rem / 365);
      rem = rem % 365;
    }

    const g_m_d = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    let gm = 1;
    let gd = rem + 1;
    for (let i = 0; i < 12; ++i) {
      if (gd <= g_m_d[i]) {
        gm = i + 1;
        break;
      }
      gd -= g_m_d[i];
    }
    
    const yyyy = gy;
    const mm = String(gm).padStart(2, "0");
    const dd = String(gd).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  } catch (err) {
    return shamsiStr;
  }
}

export function convertGregorianToShamsiNumeric(dateStr: string): string {
  if (!dateStr) return "";
  try {
    let clean = dateStr;
    if (clean.includes("T")) {
      clean = clean.split("T")[0];
    }
    const parts = clean.split("-");
    if (parts.length !== 3) return dateStr;
    const gy = parseInt(parts[0], 10);
    const gm = parseInt(parts[1], 10) - 1;
    const gd = parseInt(parts[2], 10);

    const dateObj = new Date(gy, gm, gd);
    const formatter = new Intl.DateTimeFormat('en-US-u-ca-persian', {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric'
    });
    const formattedParts = formatter.formatToParts(dateObj);
    const year = formattedParts.find(p => p.type === 'year')?.value || '1405';
    let month = formattedParts.find(p => p.type === 'month')?.value || '03';
    let day = formattedParts.find(p => p.type === 'day')?.value || '17';
    
    if (month.length === 1) month = '0' + month;
    if (day.length === 1) day = '0' + day;
    
    return `${year}/${month}/${day}`;
  } catch (err) {
    return "1405/03/17";
  }
}

export function getTodayShamsi(): string {
  try {
    const d = new Date();
    const formatter = new Intl.DateTimeFormat('en-US-u-ca-persian', {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric'
    });
    const parts = formatter.formatToParts(d);
    const year = parts.find(p => p.type === 'year')?.value || '1405';
    let month = parts.find(p => p.type === 'month')?.value || '03';
    let day = parts.find(p => p.type === 'day')?.value || '17';
    
    if (month.length === 1) month = '0' + month;
    if (day.length === 1) day = '0' + day;
    
    return `${year}/${month}/${day}`;
  } catch (err) {
    return "1405/03/17";
  }
}

