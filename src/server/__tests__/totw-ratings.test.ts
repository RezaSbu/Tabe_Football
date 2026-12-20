import { describe, it, expect, vi, afterEach } from "vitest";
import { weekNumberOf, buildWeekRatings, resolveTotwRating } from "../../shared/totwRatings";
import { recordView, pendingViewTotal } from "../services/viewTracker";

const lineup = (entries: any[]) => ({ home: entries, away: [], homeSubs: [], awaySubs: [] });

describe("totwRatings.weekNumberOf", () => {
  it("parses fa/en week labels", () => {
    expect(weekNumberOf("هفته 6")).toBe(6);
    expect(weekNumberOf("هفته ۶")).toBe(6);
    expect(weekNumberOf(6)).toBe(6);
    expect(weekNumberOf(null)).toBe(0);
    expect(weekNumberOf("نامشخص")).toBe(0);
  });
});

describe("totwRatings.buildWeekRatings", () => {
  const matches = [
    { id: "m1", league: "pro-league", seasonId: "season-1405", week: "هفته 6", lineups: lineup([{ id: "p1", rating: 8.5 }, { id: "p2", rating: "7" }]) },
    { id: "m2", league: "pro-league", seasonId: "season-1405", week: "هفته 6", lineups: lineup([{ id: "p1", rating: 9 }, { id: "p0", rating: 0 }]) },
    { id: "m3", league: "pro-league", seasonId: "season-1405", week: "هفته 5", lineups: lineup([{ id: "p1", rating: 5 }]) },
    { id: "m4", league: "league-1", seasonId: "season-1405", week: "هفته 6", lineups: lineup([{ id: "p1", rating: 4 }]) },
    { id: "m5", league: "league-2", seasonId: "season-1405", group: "b", week: "هفته 6", lineups: lineup([{ id: "p9", rating: 7.5 }]) },
    { id: "m6", league: "league-2", seasonId: "season-1405", group: "a", week: "هفته 6", lineups: lineup([{ id: "p9", rating: 6 }]) },
    { id: "m7", league: "pro-league", seasonId: "season-1404", week: "هفته 6", lineups: lineup([{ id: "p1", rating: 10 }, { id: "p-old", rating: 8 }]) },
    { id: "m8", league: "pro-league", season: "1404", week: "هفته 6", lineups: lineup([{ id: "p-old2", rating: 7.8 }]) },
  ];
  it("takes the best valid rating of the same week+league (string ratings count)", () => {
    const map = buildWeekRatings(matches, "pro-league", "", 6, "season-1405");
    expect(map.get("p1")).toBe(9);
    expect(map.get("p2")).toBe(7);
    expect(map.has("p0")).toBe(false);
  });
  it("ignores other weeks, leagues, and seasons, and respects league-2 groups", () => {
    expect(buildWeekRatings(matches, "pro-league", "", 6, "season-1405").has("p9")).toBe(false);
    expect(buildWeekRatings(matches, "pro-league", "", 6, "season-1405").has("p-old")).toBe(false);
    expect(buildWeekRatings(matches, "pro-league", "", 6, "season-1405").has("p-old2")).toBe(false);
    expect(buildWeekRatings(matches, "pro-league", "", 6, "season-1404").get("p1")).toBe(10);
    // Legacy rows carry the bare season tag "1404"; normalizeSeasonId unifies both shapes.
    expect(buildWeekRatings(matches, "pro-league", "", 6, "1404").get("p-old2")).toBe(7.8);
    expect(buildWeekRatings(matches, "league-2", "a", 6, "season-1405").get("p9")).toBe(6);
    expect(buildWeekRatings(matches, "league-2", "b", 6, "season-1405").get("p9")).toBe(7.5);
  });
  it("empty week returns empty map", () => {
    expect(buildWeekRatings(matches, "pro-league", "", 0, "season-1405").size).toBe(0);
  });
});

describe("totwRatings.resolveTotwRating", () => {
  const week = new Map<string, number>([["p1", 8.5], ["p-zero", 0]]);
  it("returns only a real week rating; never a live/stored placeholder", () => {
    expect(resolveTotwRating(week, "p1")).toBe(8.5);
    expect(resolveTotwRating(week, "p-missing")).toBeNull();
    expect(resolveTotwRating(week, "p-zero")).toBeNull();
    expect(resolveTotwRating(week, null)).toBeNull();
    expect(resolveTotwRating(null, "p1")).toBeNull();
  });
});

describe("viewTracker batch queue", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  it("records visits into the pending bucket without touching viewCount", async () => {
    vi.useFakeTimers();
    const { setDb, loadDB } = await import("../state");
    setDb({ news: [{ id: "n-batch-test", title: "t", viewCount: 100 }] } as any);
    const before = (loadDB() as any).news[0].viewCount;
    expect(recordView("news", "n-batch-test")).toBeGreaterThanOrEqual(1);
    recordView("news", "n-batch-test");
    // Still unbumped: application happens only on flush.
    expect((loadDB() as any).news[0].viewCount).toBe(before);
    expect(pendingViewTotal()).toBeGreaterThanOrEqual(2);
  });
});
