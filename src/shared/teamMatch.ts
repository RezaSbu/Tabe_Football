import { normalizePersianString } from "../server/utils/persian";

export interface TeamLike {
  id?: string | number;
  name?: string;
  [key: string]: any;
}

/**
 * Resolves a team by id, then exact normalized name, then the most specific
 * substring match. This prevents collisions between overlapping names such as
 * "استقلال" and "استقلال خوزستان" where a naive `.includes()` first match
 * would pick the wrong team based on array order.
 */
export function resolveTeam<T extends TeamLike>(teams: T[], identifier?: string | number | null): T | null {
  if (!identifier || !Array.isArray(teams) || teams.length === 0) return null;
  const raw = String(identifier).trim();
  if (!raw) return null;

  const byId = teams.find((t) => t && String(t.id) === raw);
  if (byId) return byId;

  const normInput = normalizePersianString(raw);
  if (!normInput) return null;

  const byExactName = teams.filter((t) => normalizePersianString(t?.name || "") === normInput);
  if (byExactName.length === 1) return byExactName[0];

  const containsInput = teams
    .filter((t) => {
      const n = normalizePersianString(t?.name || "");
      return !!n && n.includes(normInput);
    })
    .sort((a, b) => normalizePersianString(a.name || "").length - normalizePersianString(b.name || "").length);
  if (containsInput.length) return containsInput[0];

  const containedInInput = teams
    .filter((t) => {
      const n = normalizePersianString(t?.name || "");
      return !!n && normInput.includes(n);
    })
    .sort((a, b) => normalizePersianString(b.name || "").length - normalizePersianString(a.name || "").length);
  if (containedInInput.length) return containedInInput[0];

  return null;
}

/**
 * Exact (normalized) name comparison helper for matching teams by name
 * without substring false positives.
 */
export const isExactTeamName = (a?: string, b?: string): boolean =>
  !!a && !!b && normalizePersianString(a) === normalizePersianString(b);

/**
 * Resolves the league of a team (or of a player's team reference) from the
 * team records' divisionKey. Falls back to id/exact/substring resolution so
 * short names like "گل گهر" resolve to the record "گل گهر سیرجان" and inherit
 * its current division (promotion/relegation) instead of stale keyword lists.
 * Returns null when no team record carries a divisionKey.
 */
export function resolveTeamLeague<T extends TeamLike>(
  teams: T[],
  teamId?: string | number | null,
  teamName?: string | null
): string | null {
  if (!Array.isArray(teams) || teams.length === 0) return null;
  const resolved = resolveTeam(teams, teamId) || resolveTeam(teams, teamName);
  if (resolved && resolved.divisionKey) return String(resolved.divisionKey);
  return null;
}

/**
 * Maps the league-2 group keys to the aggregate "league-2" key used by the
 * individual (scorer/assist) statistics lists, so players of both groups
 * land in the same league-2 stats table instead of falling out entirely.
 */
export const normalizeLeagueKey = (key?: string | null): string => {
  if (key === "league-2-group-a" || key === "league-2-group-b") return "league-2";
  return key || "";
};

export interface MatchTeamIds {
  homeId: string | null;
  awayId: string | null;
}

/**
 * Resolves a match's home/away team ids against the authoritative teams table.
 * Stored match team ids are only trusted when they point at an existing team;
 * otherwise the display name is resolved with resolveTeam (exact first, then
 * most-specific). Never guesses an id or falls back to the display name, so a
 * missing team record yields null instead of a broken /team/:id route.
 */
export function resolveMatchTeamIds<T extends TeamLike>(
  teams: T[],
  match: { teamHomeId?: unknown; teamAwayId?: unknown; teamHome?: unknown; teamAway?: unknown } | null | undefined
): MatchTeamIds {
  if (!match) return { homeId: null, awayId: null };
  const list = Array.isArray(teams) ? teams : [];
  const byStoredId = (value: unknown): string | null => {
    if (value == null) return null;
    const raw = String(value).trim();
    if (!raw) return null;
    if (list.length === 0) return raw;
    const hit = list.find((t) => t && String(t.id) === raw);
    return hit && hit.id != null && String(hit.id).trim() ? String(hit.id) : null;
  };
  const byName = (value: unknown): string | null => {
    const raw = value == null ? "" : String(value).trim();
    if (!raw || list.length === 0) return null;
    const hit = resolveTeam(list, raw);
    return hit && hit.id != null && String(hit.id).trim() ? String(hit.id) : null;
  };
  return {
    homeId: byStoredId(match.teamHomeId) || byName(match.teamHome),
    awayId: byStoredId(match.teamAwayId) || byName(match.teamAway),
  };
}

/**
 * Single source of truth for team -> league resolution (server recalc AND
 * client season tables). Honors the team record's divisionKey (promotion /
 * relegation safe). The legacy id/name keyword lists were removed: every
 * real team carries a divisionKey, and keywords misclassified overlapping
 * names (bare "ذوب" / "فولاد" matched the wrong clubs). Unresolvable
 * references fall back to an explicit, documented "pro-league" default
 * instead of a misleading guess — rename mismatches surface through the
 * sync resolver's NAME_MISMATCH findings for manual correction.
 */
export function resolveTeamLeagueWithFallback<T extends TeamLike>(
  teams: T[],
  teamId?: string | number | null,
  teamName?: string | null
): string {
  const resolved = resolveTeamLeague(teams, teamId, teamName);
  if (resolved) return resolved;
  return "pro-league";
};
