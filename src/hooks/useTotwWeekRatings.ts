import { useEffect, useState } from "react";

/**
 * Fetches the real ratings entered in match lineups for one TOTW
 * season/league/group/week.
 *
 * The bulk `/api/data?lite=1` payload intentionally strips `match.lineups`,
 * so ratings must come from the slim `/api/totw-ratings` endpoint. Results are
 * cached per key for the tab's lifetime and stale responses (rapid week/league
 * switching) are aborted and ignored.
 */
export interface TotwWeekRatingsParams {
  seasonId?: string | null;
  league: string;
  group?: string;
  week: number;
  enabled?: boolean;
}

export type TotwRatingsMap = Record<string, number>;

const ratingsCache = new Map<string, TotwRatingsMap>();

function makeCacheKey(seasonId: string, league: string, group: string, week: number): string {
  return `${seasonId}|${league}|${group}|${week}`;
}

function sanitizeRatings(input: unknown): TotwRatingsMap {
  const out: TotwRatingsMap = {};
  if (!input || typeof input !== "object") return out;
  for (const [id, raw] of Object.entries(input as Record<string, unknown>)) {
    const value = typeof raw === "number" ? raw : Number(raw);
    if (id && Number.isFinite(value) && value > 0) out[id] = value;
  }
  return out;
}

interface HookState {
  key: string;
  ratings: TotwRatingsMap | null;
  loading: boolean;
}

export function useTotwWeekRatings({
  seasonId = null,
  league,
  group = "",
  week,
  enabled = true,
}: TotwWeekRatingsParams): { ratings: TotwRatingsMap | null; loading: boolean } {
  const season = String(seasonId || "");
  const leagueKey = String(league || "");
  const groupKey = String(group || "");
  const active = !!enabled && !!leagueKey && Number.isFinite(week) && week > 0;
  const key = active ? makeCacheKey(season, leagueKey, groupKey, week) : "";

  const [state, setState] = useState<HookState>(() => {
    const cached = key ? ratingsCache.get(key) : undefined;
    return { key, ratings: cached ?? null, loading: !!key && !cached };
  });

  useEffect(() => {
    if (!key) {
      setState({ key: "", ratings: null, loading: false });
      return;
    }
    const cached = ratingsCache.get(key);
    if (cached) {
      setState({ key, ratings: cached, loading: false });
      return;
    }
    const ctrl = new AbortController();
    let alive = true;
    setState({ key, ratings: null, loading: true });

    const params = new URLSearchParams({
      league: leagueKey,
      group: groupKey,
      week: String(week),
    });
    if (season) params.set("seasonId", season);

    fetch(`/api/totw-ratings?${params.toString()}`, { signal: ctrl.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (!alive) return;
        const ratings = sanitizeRatings(data?.ratings);
        ratingsCache.set(key, ratings);
        setState({ key, ratings, loading: false });
      })
      .catch(() => {
        if (!alive || ctrl.signal.aborted) return;
        // Keep the gap truthful: no cached placeholder, the UI shows "—".
        setState({ key, ratings: null, loading: false });
      });

    return () => {
      alive = false;
      ctrl.abort();
    };
  }, [key, season, leagueKey, groupKey, week]);

  // If the key changed during render (before the effect runs), never leak the
  // previous week's/league's ratings into the new selection.
  if (state.key !== key) {
    const cached = key ? ratingsCache.get(key) : undefined;
    return { ratings: cached ?? null, loading: !!key && !cached };
  }
  return { ratings: state.ratings, loading: state.loading };
}
