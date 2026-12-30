import { normalizeLeagueKey } from "./teamMatch";
import { normalizePersianString } from "../server/utils/persian";

// The audited club-movement ledger (player_club_movements + coach_club_movements)
// is the single source of truth for BOTH public transfer surfaces:
//   - "جابه‌جایی‌های ثبت‌شده" (the full ledger feed, players + coaches)
//   - "پیشخوان تیمی" (a per-team PLAYER-only projection split by half-season)
// Nothing in this module touches Transfer News or the retired manual
// team_transfers_list table.

export type MovementKind = "player" | "coach";
export type MovementLeagueKey = "all" | "pro-league" | "league-1" | "league-2";
export type HalfSeasonFilter = "first" | "second" | "all";

export const NO_CLUB_SOURCE = "بدون باشگاه";
export const NO_CLUB_DEST = "بدون باشگاه (آزاد)";

export interface ClubMovement {
  id: string;
  kind: MovementKind;
  personId: string | null;
  personName: string;
  personImage: string;
  position: string;
  fromTeamId: string | null;
  fromTeamName: string | null;
  fromTeamLogo: string;
  toTeamId: string | null;
  toTeamName: string | null;
  toTeamLogo: string;
  seasonId: string | null;
  seasonName: string | null;
  movementDate: string | null;
  note: string | null;
  createdAt: string | null;
}

export interface TeamBoardEntry {
  id: string;
  movementId: string;
  kind: MovementKind;
  personId: string | null;
  playerName: string;
  playerImage: string;
  position: string;
  fromTeam: string;
  toTeam: string;
  status: "قطعی";
  movementDate: string | null;
}

export interface TeamBoardRow {
  id: string;
  teamName: string;
  teamLogo: string;
  league: string;
  incomings: TeamBoardEntry[];
  outgoings: TeamBoardEntry[];
}

export interface ClubMovementQuery {
  kind?: string;
  seasonId?: string;
  league?: string;
  q?: string;
}

export interface ClubMovementFilterResult {
  items: ClubMovement[];
  counts: { player: number; coach: number };
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export function teamLeagueKey(team: any): string {
  const raw = team?.divisionKey ?? team?.division_key ?? team?.league ?? "";
  return normalizeLeagueKey(String(raw || "").trim());
}

function normalizeLeagueFilter(raw: unknown): string {
  const value = String(raw ?? "").trim();
  if (!value || value === "all") return "all";
  return normalizeLeagueKey(value);
}

function normalizeId(value: unknown): string | null {
  if (value == null) return null;
  const trimmed = String(value).trim();
  return trimmed ? trimmed : null;
}

function normalizeDateValue(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const trimmed = String(value).trim();
  return trimmed ? trimmed : null;
}

/** Calendar day (YYYY-MM-DD) from a date/datetime value, used for half-season cutoffs. */
export function dateKey(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

/** First-half end date (YYYY-MM-DD) configured on a season row, if any. */
export function getHalfSeasonCutoff(season: any): string | null {
  if (!season) return null;
  return dateKey(season.halfSeasonCutoff ?? season.half_season_cutoff);
}

/**
 * Normalizes the public `half` query value. Anything other than an explicit
 * "first"/"second"/"all" returns null so callers can apply their own default.
 */
export function parseHalfFilter(raw: unknown): HalfSeasonFilter | null {
  const value = String(raw ?? "").trim();
  if (value === "first" || value === "second" || value === "all") return value;
  return null;
}

/** Active half of a season (or the active season when "all" is selected). */
export function resolveCurrentHalf(
  seasons: any[],
  seasonIdRaw?: unknown,
  today: Date = new Date()
): "first" | "second" {
  const seasonId = String(seasonIdRaw ?? "").trim();
  const list = Array.isArray(seasons) ? seasons : [];
  const season =
    seasonId && seasonId !== "all"
      ? list.find((s: any) => String(s.id) === seasonId) || null
      : list.find((s: any) => s && (s.isActive === true || s.status === "current")) || null;
  const cutoff = getHalfSeasonCutoff(season);
  if (!cutoff) return "first";
  return dateKey(today) && dateKey(today)! > cutoff ? "second" : "first";
}

/** First-half cutoff for a specific season; null for "all" or when unset. */
export function getSeasonHalfCutoff(seasons: any[], seasonIdRaw?: unknown): string | null {
  const seasonId = String(seasonIdRaw ?? "").trim();
  if (!seasonId || seasonId === "all") return null;
  const list = Array.isArray(seasons) ? seasons : [];
  const season = list.find((s: any) => String(s.id) === seasonId) || null;
  return getHalfSeasonCutoff(season);
}

/**
 * Builds the enriched, deterministically sorted movement feed from the
 * in-memory database mirror. Newest first; ties break on createdAt, kind and
 * id so pagination never repeats or skips rows between pages.
 */
export function buildClubMovements(db: any): ClubMovement[] {
  const teams: any[] = Array.isArray(db?.teams) ? db.teams : [];
  const seasons: any[] = Array.isArray(db?.seasons) ? db.seasons : [];
  const teamById = (id: any) =>
    id == null || id === "" ? null : teams.find((t: any) => String(t.id) === String(id)) || null;
  const seasonOf = (id: any) =>
    id == null || id === "" ? null : seasons.find((s: any) => String(s.id) === String(id)) || null;

  const build = (
    rows: any[],
    people: any[],
    idField: string,
    kind: MovementKind
  ): ClubMovement[] =>
    (Array.isArray(rows) ? rows : []).map((m: any) => {
      const person = (Array.isArray(people) ? people : []).find(
        (p: any) => String(p.id) === String(m[idField])
      );
      const from = teamById(m.fromTeamId);
      const to = teamById(m.toTeamId);
      const season = seasonOf(m.seasonId);
      return {
        id: String(m.id),
        kind,
        personId: m[idField] != null ? String(m[idField]) : null,
        personName: person?.name || "",
        personImage: person?.image || "",
        position: person?.position || "",
        fromTeamId: normalizeId(m.fromTeamId),
        fromTeamName: from?.name || null,
        fromTeamLogo: from?.logo || "",
        toTeamId: normalizeId(m.toTeamId),
        toTeamName: to?.name || null,
        toTeamLogo: to?.logo || "",
        seasonId: m.seasonId != null ? String(m.seasonId) : null,
        seasonName: season?.name || null,
        movementDate: normalizeDateValue(m.movementDate),
        note: m.note || null,
        createdAt: normalizeDateValue(m.createdAt),
      };
    });

  const all = [
    ...build(db?.playerMovements, db?.players, "playerId", "player"),
    ...build(db?.coachMovements, db?.coaches, "coachId", "coach"),
  ];
  return sortClubMovements(all);
}

export function sortClubMovements(movements: ClubMovement[]): ClubMovement[] {
  return [...movements].sort((a, b) => {
    const byDate = String(b.movementDate || "").localeCompare(String(a.movementDate || ""));
    if (byDate !== 0) return byDate;
    const byCreated = String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
    if (byCreated !== 0) return byCreated;
    const byKind = String(a.kind || "").localeCompare(String(b.kind || ""));
    if (byKind !== 0) return byKind;
    return String(b.id || "").localeCompare(String(a.id || ""));
  });
}

/**
 * Applies season/league/search filters and (optionally) kind. `counts`
 * intentionally reflects the season+league+search scope BEFORE the kind tab
 * filter so the header can always show both player and coach totals.
 */
export function filterClubMovements(
  movements: ClubMovement[],
  teams: any[],
  query: ClubMovementQuery = {}
): ClubMovementFilterResult {
  const league = normalizeLeagueFilter(query.league);
  const seasonId = String(query.seasonId ?? "").trim();
  const q = normalizePersianString(String(query.q ?? ""));

  const leagueById = new Map<string, string>();
  for (const team of Array.isArray(teams) ? teams : []) {
    if (team && team.id != null) leagueById.set(String(team.id), teamLeagueKey(team));
  }

  const scoped = (Array.isArray(movements) ? movements : []).filter((m) => {
    if (seasonId && seasonId !== "all" && String(m.seasonId || "") !== seasonId) return false;
    if (league !== "all") {
      const keys = [m.fromTeamId, m.toTeamId]
        .map((id) => (id != null ? leagueById.get(String(id)) || "" : ""))
        .filter(Boolean);
      if (!keys.includes(league)) return false;
    }
    if (q) {
      const haystack = [m.personName, m.fromTeamName, m.toTeamName].map((v) =>
        normalizePersianString(String(v || ""))
      );
      if (!haystack.some((v) => v.includes(q))) return false;
    }
    return true;
  });

  const counts = {
    player: scoped.filter((m) => m.kind === "player").length,
    coach: scoped.filter((m) => m.kind === "coach").length,
  };
  const kind = String(query.kind || "all");
  const kindFiltered =
    kind === "player" || kind === "coach"
      ? scoped.filter((m) => m.kind === kind)
      : scoped;

  return { items: sortClubMovements(kindFiltered), counts };
}

export function parsePositiveInt(value: unknown, fallback: number): number {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function paginateMovements<T>(
  items: T[],
  pageRaw: unknown,
  limitRaw: unknown,
  defaultLimit = 20,
  maxLimit = 100
): PaginatedResult<T> {
  const limit = Math.min(maxLimit, parsePositiveInt(limitRaw, defaultLimit));
  const total = Array.isArray(items) ? items.length : 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(parsePositiveInt(pageRaw, 1), totalPages);
  const start = (page - 1) * limit;
  return {
    items: (items || []).slice(start, start + limit),
    total,
    page,
    limit,
    totalPages,
  };
}

export function getActiveSeasonId(seasons: any[]): string | null {
  const active = (Array.isArray(seasons) ? seasons : []).find(
    (s: any) => s && (s.isActive === true || s.status === "current")
  );
  return active && active.id != null ? String(active.id) : null;
}

/**
 * Empty/missing seasonId => active season (or "all" when no season is active);
 * explicit "all" => every season; any other value => that exact season id.
 */
export function resolveSeasonFilter(seasons: any[], raw: unknown): string {
  const value = String(raw ?? "").trim();
  if (!value) return getActiveSeasonId(seasons) || "all";
  return value;
}

export function mapSeasonOptions(seasons: any[]) {
  return (Array.isArray(seasons) ? seasons : []).map((s: any) => ({
    id: s.id,
    name: s.name,
    label: s.label || null,
    isActive: !!s.isActive,
    status: s.status || null,
    halfSeasonCutoff: getHalfSeasonCutoff(s),
  }));
}

const LEAGUE_ORDER: Record<string, number> = {
  "pro-league": 0,
  "league-1": 1,
  "league-2": 2,
};

/**
 * Projects ledger PLAYER movements onto the team dashboard. Coach movements
 * stay in the ledger and in the recorded-movements feed, but are intentionally
 * excluded from this board.
 *   - club A -> club B : outgoing at A, incoming at B
 *   - no club -> club B: incoming at B (source "بدون باشگاه")
 *   - club A -> no club: outgoing at A (destination "بدون باشگاه (آزاد)")
 *   - no club <-> no club: cannot be attributed to a team, omitted here
 *   - A -> A: ignored as a no-op
 *
 * `halfRaw` narrows the board to first/second half of each movement's season
 * using that season's configured `halfSeasonCutoff` date. With no cutoff on a
 * season, all of its movements belong to the first half ("second" is empty).
 */
export function buildTeamTransferBoard(
  db: any,
  seasonIdRaw?: unknown,
  halfRaw?: HalfSeasonFilter | string
): TeamBoardRow[] {
  const teams: any[] = Array.isArray(db?.teams) ? db.teams : [];
  const seasons: any[] = Array.isArray(db?.seasons) ? db.seasons : [];
  const seasonId = resolveSeasonFilter(seasons, seasonIdRaw);
  const half: HalfSeasonFilter = parseHalfFilter(halfRaw) || "all";
  const teamById = new Map<string, any>();
  for (const team of teams) {
    if (team && team.id != null) teamById.set(String(team.id), team);
  }
  const seasonById = new Map<string, any>();
  for (const season of seasons) {
    if (season && season.id != null) seasonById.set(String(season.id), season);
  }

  const inHalf = (m: ClubMovement): boolean => {
    if (half === "all") return true;
    const cutoff = getHalfSeasonCutoff(m.seasonId ? seasonById.get(String(m.seasonId)) : null);
    const day = dateKey(m.movementDate) || dateKey(m.createdAt);
    if (half === "second") return !!cutoff && !!day && day > cutoff;
    if (!cutoff || !day) return true;
    return day <= cutoff;
  };

  const movements = buildClubMovements(db).filter(
    (m) =>
      m.kind === "player" &&
      (seasonId === "all" || String(m.seasonId || "") === seasonId) &&
      inHalf(m)
  );

  const buckets = new Map<string, TeamBoardRow>();
  const ensureRow = (teamId: string): TeamBoardRow | null => {
    const existing = buckets.get(teamId);
    if (existing) return existing;
    const team = teamById.get(teamId);
    if (!team) return null;
    const row: TeamBoardRow = {
      id: teamId,
      teamName: team.name || "",
      teamLogo: team.logo || "",
      league: teamLeagueKey(team),
      incomings: [],
      outgoings: [],
    };
    buckets.set(teamId, row);
    return row;
  };

  for (const m of movements) {
    const fromId = normalizeId(m.fromTeamId);
    const toId = normalizeId(m.toTeamId);
    if (fromId && toId && fromId === toId) continue;

    const base = {
      movementId: m.id,
      kind: m.kind,
      personId: m.personId,
      playerName: m.personName,
      playerImage: m.personImage,
      position: m.position,
      status: "قطعی" as const,
      movementDate: m.movementDate,
    };

    if (toId) {
      const row = ensureRow(toId);
      if (row) {
        row.incomings.push({
          ...base,
          id: `${m.kind}-${m.id}-in`,
          fromTeam: m.fromTeamName || NO_CLUB_SOURCE,
          toTeam: m.toTeamName || row.teamName,
        });
      }
    }
    if (fromId) {
      const row = ensureRow(fromId);
      if (row) {
        row.outgoings.push({
          ...base,
          id: `${m.kind}-${m.id}-out`,
          fromTeam: m.fromTeamName || row.teamName,
          toTeam: m.toTeamName || NO_CLUB_DEST,
        });
      }
    }
  }

  return [...buckets.values()].sort((a, b) => {
    const leagueA = LEAGUE_ORDER[a.league] ?? 9;
    const leagueB = LEAGUE_ORDER[b.league] ?? 9;
    if (leagueA !== leagueB) return leagueA - leagueB;
    return a.teamName.localeCompare(b.teamName, "fa");
  });
}
