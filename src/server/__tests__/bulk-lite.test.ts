import { describe, it, expect } from "vitest";
import { buildLitePayload, LITE_NEWS_LIMIT } from "../state";

const mkNews = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `n${i}`,
    title: `title ${i}`,
    // createdAt ascending with i: n0 oldest ... n(n-1) newest
    createdAt: `2026-01-${String((i % 28) + 1).padStart(2, "0")}T10:00:00.000Z`,
    content: `FULL-BODY-${i}`,
    image: `img-${i}`,
  }));

const fullDb = () => ({
  status: "ok",
  news: mkNews(100),
  matches: [{ id: "m1" }],
  teams: [{ id: "t1" }],
  players: [{ id: "p1" }],
  standings: { x: [] },
  stats: {},
  transfers: [],
  teamTransfersList: [],
  heroSlides: [],
  ads: [{ id: "a1" }],
  coaches: [],
  liveGoals: [],
  // Keys the public applier (applyLiteData) reads. If one of these ever falls
  // into LITE_DROPPED_TABLES, public pages silently lose that surface.
  predictions: { m1: { a: 1 } },
  weeklyPoll: { question: "q", options: [] },
  popularTeams: [{ name: "t" }],
  historicalData: { 1405: {} },
  bracket: { round1: [] },
  selectedCombinations: [{ id: "c1" }],
  images: [{ id: "i1" }],
  coachMovements: [],
  coachAppointments: [],
  currentSeason: "1405",
  lastScraped: "2026-01-01T00:00:00.000Z",
  media_files: [{ id: "huge" }],
  football_Finished_Games: [{ id: "arch" }],
  futsal_Finished_Games: [],
  football_Now_Games: [],
  futsal_Now_Games: [],
  Feature_Games: [{ id: "draft" }],
  football_Feature_Games: [{ id: "draft2" }],
  futsal_Feature_Games: [],
  submissions: [{ id: "inbox" }],
  playerMovements: [{ id: "hist" }],
  lifecycleEvents: [],
  lifecycleReasons: [],
});

describe("buildLitePayload", () => {
  it("drops the heavy admin/archive tables", () => {
    const lite = buildLitePayload(fullDb());
    for (const k of [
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
    ]) {
      expect(lite, `key ${k}`).not.toHaveProperty(k);
    }
  });

  it("keeps every first-paint table (players/matches are projected, see below)", () => {
    const db = fullDb();
    const lite = buildLitePayload(db);
    // Mirrors the keys applyLiteData reads (src/hooks/useAppData.ts). The
    // public boot and the public poll both apply this slice, so a key that
    // disappears here breaks a page with no other symptom. `players` and
    // `matches` are projected copies, asserted separately.
    for (const k of [
      "teams",
      "standings",
      "stats",
      "transfers",
      "teamTransfersList",
      "ads",
      "coaches",
      "liveGoals",
      "predictions",
      "weeklyPoll",
      "popularTeams",
      "historicalData",
      "bracket",
      "selectedCombinations",
      "images",
      "coachMovements",
      "coachAppointments",
    ]) {
      expect(lite[k], `key ${k}`).toBe(db[k as keyof typeof db]);
    }
    expect(lite.heroSlides).toEqual(db.heroSlides);
    expect(lite.currentSeason).toBe(db.currentSeason);
    expect(lite.lastScraped).toBe(db.lastScraped);
  });

  it("enriches hero slides with source metadata without adding old news to the slice", () => {
    const db = fullDb();
    db.news[0] = { ...db.news[0], viewCount: 2345, category: "pro-league" } as any;
    db.heroSlides = [
      { id: "hs1", sourceType: "news", sourceId: "n0", title: "old", active: true },
      { id: "hs2", sourceType: "news", sourceId: "n99", title: "new", active: true },
      { id: "hs3", sourceType: "custom", sourceId: "", title: "custom", active: true },
      { id: "hs4", sourceType: "news", sourceId: "missing", title: "gone", active: true },
    ] as any;
    const lite = buildLitePayload(db);
    // The old referenced news is NOT added to the public news slice...
    expect(lite.news.some((n: any) => n.id === "n0")).toBe(false);
    // ...but its metadata is copied onto the slide so the slider shows real data.
    expect(lite.heroSlides[0]).toMatchObject({
      id: "hs1",
      sourceViewCount: 2345,
      sourceCategory: "pro-league",
    });
    expect(lite.heroSlides[0].sourceCreatedAt).toBe(db.news[0].createdAt);
    expect(lite.heroSlides[1]).toMatchObject({ sourceViewCount: 0 });
    expect(lite.heroSlides[1].sourceCreatedAt).toBe(db.news[99].createdAt);
    expect(lite.heroSlides[2]).not.toHaveProperty("sourceViewCount");
    expect(lite.heroSlides[3]).not.toHaveProperty("sourceViewCount");
    // Original DB objects are never mutated by the projection.
    expect(db.heroSlides[0]).not.toHaveProperty("sourceViewCount");
  });

  it("drops player.ratingsHistory but keeps every other player field", () => {
    const db = fullDb();
    db.players = [
      { id: "p1", name: "one", seasonStats: { goals: 1 }, ratingsHistory: [{ matchId: "m1" }] },
      { id: "p2", name: "two" },
    ] as any;
    const lite = buildLitePayload(db);
    expect(lite.players).toHaveLength(2);
    expect(lite.players[0]).not.toHaveProperty("ratingsHistory");
    expect(lite.players[0]).toMatchObject({ id: "p1", name: "one", seasonStats: { goals: 1 } });
    // The full payload keeps it: the player profile reads the field itself.
    expect((db.players[0] as any).ratingsHistory).toEqual([{ matchId: "m1" }]);
    // A player without the field is returned as-is.
    expect(lite.players[1]).toBe(db.players[1]);
  });

  it("drops match lineups/events but keeps the rest plus hasLineups", () => {
    const db = fullDb();
    db.matches = [
      { id: "m1", scoreHome: 2, lineups: { home: [{ id: "a" }], away: [] }, events: [{ type: "goal" }] },
      { id: "m2", scoreHome: 0, lineups: { home: [], away: [] }, events: [] },
    ] as any;
    const lite = buildLitePayload(db);
    expect(lite.matches[0]).not.toHaveProperty("lineups");
    expect(lite.matches[0]).not.toHaveProperty("events");
    expect(lite.matches[0]).toMatchObject({ id: "m1", scoreHome: 2, hasLineups: true });
    expect(lite.matches[1]).toMatchObject({ id: "m2", hasLineups: false });
    // Detail pages read the real XI from /api/detail/match/:id.
    expect((db.matches[0] as any).lineups.home).toEqual([{ id: "a" }]);
  });

  it(`trims news to the newest ${LITE_NEWS_LIMIT} with bodies intact`, () => {
    const lite = buildLitePayload(fullDb());
    expect(lite.news).toHaveLength(LITE_NEWS_LIMIT);
    // newest-first: createdAt must be non-increasing
    const dates = lite.news.map((n: any) => n.createdAt);
    const sorted = [...dates].sort().reverse();
    expect(dates).toEqual(sorted);
    // detail pages keep working: bodies survive the trim
    for (const n of lite.news) {
      expect(n.content).toMatch(/^FULL-BODY-/);
    }
  });

  it("keeps all news when under the limit, newest-first", () => {
    const db = fullDb();
    db.news = mkNews(10);
    const lite = buildLitePayload(db);
    expect(lite.news).toHaveLength(10);
    expect(lite.news[0].createdAt >= lite.news[9].createdAt).toBe(true);
  });

  it("tolerates missing/empty input without throwing", () => {
    expect(buildLitePayload(null)).toMatchObject({ news: [] });
    expect(buildLitePayload({})).toMatchObject({ news: [] });
    expect(buildLitePayload({ news: null }).news).toEqual([]);
  });
});
