import { useState, useEffect } from "react";

// Shared season-data hook for League/Stats surfaces (profile pages use the
// detail embeds instead — no extra round trip there). Module-level caches so
// switching tabs never refetches: seasons list once, each season's bulk rows
// (47 team rows + ~650 player rows) once.

let seasonsCache: any[] | null = null;
let seasonsInflight: Promise<any[]> | null = null;
const rowsCache = new Map<string, { teamRows: any[]; playerRows: any[] }>();
// Career view needs every season's player + team rows at once (two requests,
// then cached). Fetched lazily: visitors who stay on the current season never
// pay for it. Team rows carry the per-season recorded-match denominators.
let careerRowsCache: { playerRows: any[]; teamRows: any[] } | null = null;
let careerRowsInflight: Promise<{ playerRows: any[]; teamRows: any[] }> | null = null;

export function fetchSeasonsList(): Promise<any[]> {
  if (seasonsCache) return Promise.resolve(seasonsCache);
  if (!seasonsInflight) {
    seasonsInflight = fetch("/api/seasons")
      .then((r) => r.json())
      .then((d) => {
        seasonsCache = Array.isArray(d.seasons) ? d.seasons : [];
        return seasonsCache as any[];
      })
      .catch(() => {
        seasonsCache = [];
        return [];
      })
      .finally(() => {
        seasonsInflight = null;
      });
  }
  return seasonsInflight;
}

export function useSeasons() {
  const [seasons, setSeasons] = useState<any[]>(seasonsCache || []);
  useEffect(() => {
    let alive = true;
    fetchSeasonsList().then((list) => {
      if (alive) setSeasons(list);
    });
    return () => {
      alive = false;
    };
  }, []);
  return seasons;
}

export function useSeasonData(seasonId: string | null | undefined) {
  const [data, setData] = useState<{ teamRows: any[]; playerRows: any[] }>({ teamRows: [], playerRows: [] });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!seasonId || seasonId === "career") {
      setData({ teamRows: [], playerRows: [] });
      setLoading(false);
      return;
    }
    const cached = rowsCache.get(seasonId);
    if (cached) {
      setData(cached);
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    Promise.all([
      fetch(`/api/team-season-stats?seasonId=${encodeURIComponent(seasonId)}`, { signal: ctrl.signal }).then((r) => r.json()),
      fetch(`/api/player-season-stats?seasonId=${encodeURIComponent(seasonId)}`, { signal: ctrl.signal }).then((r) => r.json()),
    ])
      .then(([t, p]) => {
        const entry = {
          teamRows: Array.isArray(t.rows) ? t.rows : [],
          playerRows: Array.isArray(p.rows) ? p.rows : [],
        };
        rowsCache.set(seasonId, entry);
        setData(entry);
      })
      .catch(() => {
        // aborted or offline; keep previous data
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => {
      ctrl.abort();
    };
  }, [seasonId]);

  return { ...data, loading };
}

/**
 * Every season's player-stat and team-stat rows, used only by the "career"
 * view of the stats/position boards. Requests are made once and cached at
 * module level; the hook is inert unless `enabled` is true.
 */
export function useCareerPlayerRows(enabled: boolean) {
  const [data, setData] = useState<{ playerRows: any[]; teamRows: any[] }>(
    () => careerRowsCache || { playerRows: [], teamRows: [] }
  );
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    if (careerRowsCache) {
      setData(careerRowsCache);
      return;
    }
    let alive = true;
    setLoading(true);
    if (!careerRowsInflight) {
      careerRowsInflight = Promise.all([
        fetch("/api/player-season-stats").then((r) => r.json()),
        fetch("/api/team-season-stats").then((r) => r.json()),
      ])
        .then(([p, t]) => {
          const entry = {
            playerRows: Array.isArray(p.rows) ? p.rows : [],
            teamRows: Array.isArray(t.rows) ? t.rows : [],
          };
          careerRowsCache = entry;
          return entry;
        })
        .catch(() => {
          const empty = { playerRows: [], teamRows: [] };
          careerRowsCache = empty;
          return empty;
        })
        .finally(() => {
          careerRowsInflight = null;
        });
    }
    const inflight = careerRowsInflight;
    if (!inflight) {
      setLoading(false);
      return;
    }
    inflight.then((entry) => {
      if (alive) {
        setData(entry);
        setLoading(false);
      }
    });
    return () => {
      alive = false;
    };
  }, [enabled]);

  return { rows: data.playerRows, teamRows: data.teamRows, loading };
}
