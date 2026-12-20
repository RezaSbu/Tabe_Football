import { normalizeLeagueKey, resolveTeam } from "./teamMatch";
import { normalizePersianString } from "../server/utils/persian";

/**
 * Shared rating-eligibility rule.
 *
 * A player may appear on any average-rating board only when they actually
 * played enough of their team's recorded season: at least two thirds of the
 * team's matches that have recorded data (a non-empty lineup on that team's
 * side) in the same season + league + group, plus at least one valid rating.
 *
 * Everything here is pure so the server recalc, the season-stats endpoint,
 * the client fallback and the local season aggregates can never disagree.
 */

export function requiredAppearances(recordedTeamMatches: number): number {
  const recorded = Number(recordedTeamMatches);
  if (!Number.isFinite(recorded) || recorded <= 0) return 0;
  return Math.ceil((recorded * 2) / 3);
}

export interface RatingEligibilityInput {
  /** Appearances in the same scope (leagueStats.matches / cupStats.matches). */
  appearances: number;
  /** Number of valid ratings recorded for the player in that scope. */
  ratingCount: number;
  /** Team's recorded matches in the same season + league + group. */
  recordedTeamMatches: number;
}

export function isRatingEligible({
  appearances,
  ratingCount,
  recordedTeamMatches,
}: RatingEligibilityInput): boolean {
  const recorded = Number(recordedTeamMatches);
  const apps = Number(appearances);
  const ratings = Number(ratingCount);
  if (!Number.isFinite(recorded) || recorded <= 0) return false;
  if (!Number.isFinite(ratings) || ratings <= 0) return false;
  if (!Number.isFinite(apps) || apps < 0) return false;
  return apps >= requiredAppearances(recorded);
}

/** Average rating from the raw sum/count pair; null when there is no sample. */
export function ratingAverage(ratingSum: number, ratingCount: number): number | null {
  const count = Number(ratingCount);
  const sum = Number(ratingSum);
  if (!Number.isFinite(count) || count <= 0) return null;
  if (!Number.isFinite(sum)) return null;
  return sum / count;
}

/** A team side has recorded data when its starters or bench list is non-empty. */
export function hasRecordedTeamLineup(lineups: any, side: "home" | "away"): boolean {
  let value = lineups;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return false;
    }
  }
  if (!value || typeof value !== "object") return false;
  const starters = side === "home" ? value.home : value.away;
  const subs = side === "home" ? value.homeSubs : value.awaySubs;
  return (Array.isArray(starters) && starters.length > 0) || (Array.isArray(subs) && subs.length > 0);
}

/** Normalizes "1405" / "season-1405" / " season-1405 " to "season-1405". */
export function normalizeSeasonIdValue(value: unknown): string | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const withoutPrefix = raw.replace(/^season-/i, "");
  return `season-${withoutPrefix}`;
}

/** Resolves a match's season id (stored seasonId/season_id/season, then fallback). */
export function matchSeasonIdOf(match: any, fallback?: string | null): string | null {
  if (!match) return normalizeSeasonIdValue(fallback);
  const raw = match.seasonId ?? match.season_id ?? match.season;
  return normalizeSeasonIdValue(raw) || normalizeSeasonIdValue(fallback);
}

/** Match group key normalized to "a" | "b" | "" (legacy matches may omit it). */
export function matchGroupOf(match: any): string {
  const raw = match?.group ?? match?.groupKey ?? match?.group_key ?? "";
  const value = String(raw ?? "").trim();
  return value === "a" || value === "b" ? value : "";
}

export interface TeamCompetitionScope {
  league: string;
  group: string | null;
}

/**
 * Maps a team's divisionKey to its competition scope. League-2 teams carry a
 * group suffix; the rating rule is scoped per group, so the group is kept.
 * Teams without a divisionKey follow the shared pro-league fallback used by
 * the rest of the app.
 */
export function teamCompetitionScopeFromDivisionKey(divisionKey: unknown): TeamCompetitionScope {
  const raw = String(divisionKey ?? "").trim();
  if (!raw) return { league: "pro-league", group: null };
  if (raw === "league-2-group-a") return { league: "league-2", group: "a" };
  if (raw === "league-2-group-b") return { league: "league-2", group: "b" };
  if (raw === "league-2") return { league: "league-2", group: null };
  return { league: normalizeLeagueKey(raw), group: null };
}

export function recordedScopeKey(
  teamId: unknown,
  seasonId: unknown,
  league: unknown,
  group?: string | null
): string {
  const sid = normalizeSeasonIdValue(seasonId) || "";
  return `${String(teamId ?? "")}~${sid}~${normalizeLeagueKey(String(league ?? ""))}~${String(group || "")}`;
}

export interface RecordedTeamMatchCounts {
  /** Keyed by recordedScopeKey(teamId, seasonId, league, group). */
  league: Record<string, number>;
  /** Keyed by recordedScopeKey(teamId, seasonId, "hazfi-cup", ""). */
  cup: Record<string, number>;
}

function buildTeamResolver(teams: any[]) {
  const list = Array.isArray(teams) ? teams : [];
  const byId = new Map<string, any>();
  const byName = new Map<string, any>();
  for (const team of list) {
    if (!team) continue;
    if (team.id != null && String(team.id).trim()) byId.set(String(team.id).trim(), team);
    const name = String(team.name ?? "").trim();
    if (name) {
      if (!byName.has(name)) byName.set(name, team);
      const norm = normalizePersianString(name);
      if (norm && !byName.has(norm)) byName.set(norm, team);
    }
  }
  return (id: unknown, name: unknown): any | null => {
    const rawId = id != null ? String(id).trim() : "";
    if (rawId) {
      const hit = byId.get(rawId);
      if (hit) return hit;
    }
    const rawName = name != null ? String(name).trim() : "";
    if (rawName) {
      const hit = byName.get(rawName) || byName.get(normalizePersianString(rawName));
      if (hit) return hit;
      const resolved = resolveTeam(list, rawName);
      if (resolved) return resolved;
    }
    if (rawId) return resolveTeam(list, rawId);
    return null;
  };
}

/**
 * Counts, per team + season + competition scope, the finished matches in which
 * that team side has recorded lineup data. This is the denominator of the
 * two-thirds rating rule ("بازی‌های دارای آمار ثبت‌شدهٔ تیم").
 */
export function collectRecordedTeamMatches(
  matches: any[],
  teams: any[],
  fallbackSeasonId?: string | null
): RecordedTeamMatchCounts {
  const counts: RecordedTeamMatchCounts = { league: {}, cup: {} };
  const teamList = Array.isArray(teams) ? teams : [];
  const findTeam = buildTeamResolver(teamList);
  const bump = (bucket: Record<string, number>, key: string) => {
    bucket[key] = (bucket[key] || 0) + 1;
  };

  for (const match of Array.isArray(matches) ? matches : []) {
    if (!match) continue;
    if (match.status !== "finished" || match.isAutoFinished) continue;
    const league = normalizeLeagueKey(String(match.league ?? "").trim());
    if (!league) continue;
    const seasonId = matchSeasonIdOf(match, fallbackSeasonId) || "";
    if (!seasonId) continue;
    const isCup = league === "hazfi-cup";
    const group = isCup ? "" : matchGroupOf(match);

    const sides: Array<{ side: "home" | "away"; team: any }> = [
      { side: "home", team: findTeam(match.teamHomeId, match.teamHome) },
      { side: "away", team: findTeam(match.teamAwayId, match.teamAway) },
    ];

    for (const { side, team } of sides) {
      if (!team || team.id == null || !String(team.id).trim()) continue;
      if (!hasRecordedTeamLineup(match.lineups, side)) continue;
      const teamId = String(team.id);

      if (isCup) {
        bump(counts.cup, recordedScopeKey(teamId, seasonId, "hazfi-cup", ""));
      } else {
        bump(counts.league, recordedScopeKey(teamId, seasonId, league, group));
      }
    }
  }

  return counts;
}

/**
 * All-time variant for boards that do not retain a single season: sums the
 * per-season recorded-match denominators for the team's competition scope.
 */
export function totalRecordedMatchesForTeam(
  counts: RecordedTeamMatchCounts | null | undefined,
  team: any,
  scope: "league" | "cup" = "league"
): number {
  if (!counts || !team || team.id == null || !String(team.id).trim()) return 0;
  const prefix = `${String(team.id).trim()}~`;
  const bucket = scope === "cup" ? counts.cup : counts.league;
  let total = 0;
  for (const [key, value] of Object.entries(bucket || {})) {
    if (key.startsWith(prefix)) total += Number(value) || 0;
  }
  return total;
}

/**
 * Reads a team's recorded-match denominator for one season + competition.
 * Summing the team's own season buckets keeps the denominator tied to the
 * league/group the team actually played in that season (even after a later
 * promotion, relegation or group switch).
 */
export function recordedMatchesForTeam(
  counts: RecordedTeamMatchCounts | null | undefined,
  team: any,
  seasonId: unknown,
  scope: "league" | "cup" = "league"
): number {
  if (!counts || !team || team.id == null || !String(team.id).trim()) return 0;
  const sid = normalizeSeasonIdValue(seasonId) || "";
  const prefix = `${String(team.id).trim()}~${sid}~`;
  const bucket = scope === "cup" ? counts.cup : counts.league;
  let total = 0;
  for (const [key, value] of Object.entries(bucket || {})) {
    if (key.startsWith(prefix)) total += Number(value) || 0;
  }
  return total;
}
