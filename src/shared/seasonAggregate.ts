import { PositionCandidate } from "./positionLeaders";
import { normalizeLeagueKey, resolveTeam, resolveTeamLeagueWithFallback } from "./teamMatch";
import {
  isRatingEligible,
  normalizeSeasonIdValue,
  ratingAverage,
} from "./ratingEligibility";

/**
 * Aggregates raw player-season-stat rows into per-player totals for one scope
 * (a single season, or every season for the career view).
 *
 * The eligibility convention mirrors the server leaderboards: a player belongs
 * to a league through their CURRENT club, while only the numbers are scoped by
 * the rows passed in. That way a mid-season transfer never splits a player into
 * two leaderboard rows.
 *
 * Rating numbers additionally follow the shared two-thirds rule
 * (shared/ratingEligibility): each season is checked against that season's
 * recorded-team-match denominator for the player's current club, and only
 * qualified seasons contribute ratingSum/ratingCount. Goals/assists/clean
 * sheets and appearances stay ungated so scoring boards keep every row.
 *
 * Shared by the stats page and the league tables so the two surfaces can never
 * disagree about who qualifies or which club is displayed.
 */
export interface SeasonAggregateOptions {
  rows: any[];
  players: any[];
  teams: any[];
  /** Which bucket of each row to read ("leagueStats" or "cupStats"). */
  split: "leagueStats" | "cupStats";
  /** Normalized league key, or null for cup scope (no league filter). */
  wantLeague: string | null;
  /**
   * Per-team-season rows from /api/team-season-stats, carrying the
   * recordedPlayed / recordedCupPlayed denominators. Missing => no team has a
   * recorded-match denominator, so nobody qualifies for rating boards.
   */
  teamRows?: any[];
}

export interface AggregatedPlayer {
  id: string;
  name: string;
  team: string;
  position: string;
  goals: number;
  assists: number;
  cleanSheets: number;
  /** Rating sum/count from seasons that passed the two-thirds rule. */
  ratingSum: number;
  ratingCount: number;
  /** Appearances (split.matches) across every row in scope. */
  matches: number;
  /** True when at least one season qualified with a positive rating sample. */
  ratingEligible: boolean;
  /** Recorded team matches used as denominator (sum of qualified seasons). */
  recordedTeamMatches: number;
}

interface SeasonSplitTotals {
  goals: number;
  assists: number;
  cleanSheets: number;
  ratingSum: number;
  ratingCount: number;
  matches: number;
}

function emptyTotals(): SeasonSplitTotals {
  return { goals: 0, assists: 0, cleanSheets: 0, ratingSum: 0, ratingCount: 0, matches: 0 };
}

function rowSeasonKey(row: any): string {
  return normalizeSeasonIdValue(row?.seasonId ?? row?.season_id ?? row?.season) || "unknown";
}

function recordedForClub(
  teamRows: any[] | undefined,
  club: any,
  seasonKey: string,
  split: "leagueStats" | "cupStats"
): number {
  if (!club || club.id == null) return 0;
  const clubId = String(club.id);
  for (const row of Array.isArray(teamRows) ? teamRows : []) {
    if (!row) continue;
    const teamId = String(row.teamId ?? row.team_id ?? "");
    if (teamId !== clubId) continue;
    const rowSeason = normalizeSeasonIdValue(row.seasonId ?? row.season_id ?? row.season);
    if (seasonKey !== "unknown" && rowSeason !== seasonKey) continue;
    if (split === "cupStats") {
      return Number(row.recordedCupPlayed ?? row.recorded_cup_played ?? 0) || 0;
    }
    return Number(row.recordedPlayed ?? row.recorded_played ?? 0) || 0;
  }
  return 0;
}

export function aggregateSeasonRows({
  rows,
  players,
  teams,
  split,
  wantLeague,
  teamRows,
}: SeasonAggregateOptions): AggregatedPlayer[] {
  const useCup = wantLeague == null;
  const pById = new Map<string, any>();
  for (const p of players || []) {
    if (p && p.id != null && !pById.has(String(p.id))) pById.set(String(p.id), p);
  }

  const currentClubOf = (pid: string): any | null => {
    const p = pById.get(pid);
    if (!p) return null;
    if (!p.teamId && !p.teamName) return null;
    const name = String(p.teamName || "");
    if (!name || name === "بازیکن آزاد" || name === "بدون باشگاه") return null;
    return resolveTeam(teams, p.teamId || p.teamName) || null;
  };

  // playerId -> seasonKey -> totals. Keeping rows that only carry appearances
  // is required: appearances are the numerator of the two-thirds rule even
  // when that particular club row has no goals/ratings.
  const seasonsByPlayer = new Map<string, Map<string, SeasonSplitTotals>>();
  for (const row of rows || []) {
    if (!row || row.playerId == null) continue;
    const stats = row[split] || {};
    const goals = Number(stats.goals) || 0;
    const assists = Number(stats.assists) || 0;
    const cleanSheets = Number(stats.cleanSheets) || 0;
    const ratingSum = Number(stats.ratingSum) || 0;
    const ratingCount = Number(stats.ratingCount) || 0;
    const matches = Number(stats.matches) || 0;
    if (goals === 0 && assists === 0 && cleanSheets === 0 && ratingCount === 0 && matches === 0) {
      continue;
    }

    const key = String(row.playerId);
    let seasonMap = seasonsByPlayer.get(key);
    if (!seasonMap) {
      seasonMap = new Map<string, SeasonSplitTotals>();
      seasonsByPlayer.set(key, seasonMap);
    }
    const seasonKey = rowSeasonKey(row);
    let totals = seasonMap.get(seasonKey);
    if (!totals) {
      totals = emptyTotals();
      seasonMap.set(seasonKey, totals);
    }
    totals.goals += goals;
    totals.assists += assists;
    totals.cleanSheets += cleanSheets;
    totals.ratingSum += ratingSum;
    totals.ratingCount += ratingCount;
    totals.matches += matches;
  }

  const output: AggregatedPlayer[] = [];
  for (const [pid, seasonMap] of seasonsByPlayer.entries()) {
    const player = pById.get(pid);
    const club = currentClubOf(pid);

    if (!useCup) {
      // Current club decides the league: players without a club never appear.
      if (!club) continue;
      if (normalizeLeagueKey(resolveTeamLeagueWithFallback(teams, club.id, club.name)) !== wantLeague) continue;
    }

    const aggregate: AggregatedPlayer = {
      id: pid,
      name: player?.name || "",
      team: "",
      position: player?.position || "",
      goals: 0,
      assists: 0,
      cleanSheets: 0,
      ratingSum: 0,
      ratingCount: 0,
      matches: 0,
      ratingEligible: false,
      recordedTeamMatches: 0,
    };

    for (const [seasonKey, totals] of seasonMap.entries()) {
      aggregate.goals += totals.goals;
      aggregate.assists += totals.assists;
      aggregate.cleanSheets += totals.cleanSheets;
      aggregate.matches += totals.matches;

      const recorded = recordedForClub(teamRows, club, seasonKey, split);
      const eligible = isRatingEligible({
        appearances: totals.matches,
        ratingCount: totals.ratingCount,
        recordedTeamMatches: recorded,
      });
      if (eligible) {
        aggregate.ratingSum += totals.ratingSum;
        aggregate.ratingCount += totals.ratingCount;
        aggregate.recordedTeamMatches += recorded;
        if (totals.ratingCount > 0 && ratingAverage(totals.ratingSum, totals.ratingCount) != null) {
          aggregate.ratingEligible = true;
        }
      }
    }

    if (aggregate.goals === 0 && aggregate.assists === 0 && aggregate.cleanSheets === 0 && aggregate.ratingCount === 0) {
      continue;
    }
    aggregate.team = club ? club.name : player?.teamName || "";
    output.push(aggregate);
  }
  return output;
}

export function toPositionCandidates(rows: AggregatedPlayer[]): PositionCandidate[] {
  return (rows || [])
    .filter((row) => row && row.ratingEligible && row.ratingCount > 0)
    .map((row) => ({
      id: row.id,
      name: row.name,
      team: row.team,
      position: row.position,
      rating: row.ratingCount > 0 ? row.ratingSum / row.ratingCount : 0,
      matches: row.matches,
    }));
}
