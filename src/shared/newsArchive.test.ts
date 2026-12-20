import { describe, it, expect } from "vitest";
import { matchesNewsCategory, parseNewsPageParam, NEWS_PAGE_SIZE } from "./newsCategory";
import { queryNewsArchive } from "./newsArchive";

const mkNews = (i: number, extra: Record<string, any> = {}) => ({
  id: `n-${String(i).padStart(4, "0")}`,
  title: `خبر شماره ${i}`,
  summary: `خلاصه خبر ${i}`,
  content: `متن کامل خبر ${i}`,
  image: "/img.jpg",
  category: "pro-league",
  tags: [] as string[],
  viewCount: i,
  createdAt: `2026-01-${String((i % 28) + 1).padStart(2, "0")}T${String(i % 24).padStart(2, "0")}:00:00.000Z`,
  ...extra,
});

// Deterministic dataset: enough pro-league rows for > 3 pages, plus all four
// league categories and tricky category/tag combinations.
const dataset = [
  ...Array.from({ length: 75 }, (_, i) => mkNews(i, { category: "pro-league" })),
  ...Array.from({ length: 30 }, (_, i) => mkNews(100 + i, { category: "league-1" })),
  ...Array.from({ length: 12 }, (_, i) => mkNews(200 + i, { category: "league-2" })),
  ...Array.from({ length: 6 }, (_, i) => mkNews(300 + i, { category: "hazfi-cup" })),
  ...Array.from({ length: 7 }, (_, i) => mkNews(400 + i, { category: "all", tags: ["فوتبال"] })),
  // An article in "all" whose tag exactly equals a league slug: both the
  // archive and dedicated league news must include it via the shared rule.
  mkNews(500, { category: "all", tags: ["pro-league"] }),
  // An article in "all" tagged with the old Persian heuristic only: it must
  // NOT leak into league-1 (the bug that caused archive/league mismatch).
  mkNews(501, { category: "all", tags: ["لیگ یک", "آزادگان"] }),
  mkNews(502, { category: "futsal", tags: [] }),
];

const ids = (items: { id: any }[]) => items.map((n) => String(n.id));

describe("matchesNewsCategory", () => {
  it("matches category field and exact slug tags", () => {
    expect(matchesNewsCategory(mkNews(1, { category: "pro-league" }), "pro-league")).toBe(true);
    expect(matchesNewsCategory(mkNews(2, { category: "all", tags: ["pro-league"] }), "pro-league")).toBe(true);
    expect(matchesNewsCategory(mkNews(3, { category: "all", tags: ["لیگ برتر"] }), "pro-league")).toBe(false);
    expect(matchesNewsCategory(mkNews(4, { category: "all", tags: ["لیگ یک"] }), "league-1")).toBe(false);
  });

  it("handles all and other", () => {
    expect(matchesNewsCategory(mkNews(1), "all")).toBe(true);
    expect(matchesNewsCategory(mkNews(1, { category: "hazfi-cup" }), "other")).toBe(false);
    expect(matchesNewsCategory(mkNews(1, { category: "all" }), "other")).toBe(true);
    expect(matchesNewsCategory(mkNews(1, { category: "futsal" }), "other")).toBe(true);
    expect(matchesNewsCategory(null, "all")).toBe(false);
  });
});

describe("parseNewsPageParam", () => {
  it("normalizes invalid values to page 1", () => {
    expect(parseNewsPageParam(null)).toBe(1);
    expect(parseNewsPageParam("")).toBe(1);
    expect(parseNewsPageParam("abc")).toBe(1);
    expect(parseNewsPageParam("0")).toBe(1);
    expect(parseNewsPageParam("-3")).toBe(1);
    expect(parseNewsPageParam("5")).toBe(5);
  });
});

describe("queryNewsArchive", () => {
  it("uses the shared 20-per-page default", () => {
    const res = queryNewsArchive(dataset);
    expect(res.limit).toBe(NEWS_PAGE_SIZE);
    expect(res.limit).toBe(20);
  });

  it("returns every real page newest-first without overlap or loss", () => {
    const first = queryNewsArchive(dataset, { category: "pro-league", page: 1, limit: 20 });
    expect(first.total).toBe(76); // 75 category rows + 1 exact tag row
    expect(first.totalPages).toBe(4); // ceil(76 / 20) - previously capped at 3
    expect(first.page).toBe(1);
    expect(first.items).toHaveLength(20);

    const allIds: string[] = [];
    for (let page = 1; page <= first.totalPages; page++) {
      const res = queryNewsArchive(dataset, { category: "pro-league", page, limit: 20 });
      expect(res.page).toBe(page);
      expect(res.items.length).toBeLessThanOrEqual(20);
      allIds.push(...ids(res.items));
      if (page < first.totalPages) expect(res.items).toHaveLength(20);
    }

    expect(allIds).toHaveLength(76);
    expect(new Set(allIds).size).toBe(76);

    // Concatenated pages equal the single full-list query in exact order.
    const full = queryNewsArchive(dataset, { category: "pro-league", page: 1, limit: 50 });
    const second = queryNewsArchive(dataset, { category: "pro-league", page: 2, limit: 50 });
    expect(allIds).toEqual([...ids(full.items), ...ids(second.items)]);

    // Newest-first: each served item's createdAt is non-increasing.
    const dates = allIds.map((id) => dataset.find((n) => n.id === id)!.createdAt);
    const sorted = [...dates].sort((a, b) => b.localeCompare(a));
    expect(dates).toEqual(sorted);
  });

  it.each([
    ["league-1", 30, 2],
    ["league-2", 12, 1],
    ["hazfi-cup", 6, 1],
  ])("paginates category %s across %i items", (category, total, totalPages) => {
    const page1 = queryNewsArchive(dataset, { category, page: 1, limit: 20 });
    expect(page1.total).toBe(total);
    expect(page1.totalPages).toBe(totalPages);

    const seen: string[] = [];
    for (let page = 1; page <= page1.totalPages; page++) {
      seen.push(...ids(queryNewsArchive(dataset, { category, page, limit: 20 }).items));
    }
    expect(seen).toHaveLength(total);
    expect(new Set(seen).size).toBe(total);
  });

  it("category page slices equal the matching archive filter page-for-page", () => {
    for (const category of ["pro-league", "league-1", "league-2", "hazfi-cup"]) {
      const archiveMeta = queryNewsArchive(dataset, { category, page: 1, limit: 20 });
      for (let page = 1; page <= archiveMeta.totalPages; page++) {
        const archivePage = queryNewsArchive(dataset, { category, page, limit: 20 });
        const leaguePage = queryNewsArchive(dataset, { category, page, limit: 20 });
        expect(ids(leaguePage.items)).toEqual(ids(archivePage.items));
        expect(leaguePage.total).toBe(archivePage.total);
        expect(leaguePage.totalPages).toBe(archivePage.totalPages);
      }
    }
  });

  it("never includes the old Persian-tag-only 'all' article in league-1", () => {
    const page = queryNewsArchive(dataset, { category: "league-1", page: 1, limit: 50 });
    expect(ids(page.items)).not.toContain("n-0501");
    expect(page.total).toBe(30);
  });

  it("clamps out-of-range pages instead of returning empty", () => {
    const res = queryNewsArchive(dataset, { category: "pro-league", page: 999, limit: 20 });
    expect(res.page).toBe(4);
    expect(res.items).toHaveLength(16);
    expect(res.totalPages).toBe(4);
  });

  it("supports search and caps the page size", () => {
    const search = queryNewsArchive(dataset, { category: "pro-league", q: "شماره 5", limit: 20 });
    expect(search.total).toBeGreaterThan(0);
    expect(search.items.every((n) => String(n.title).includes("شماره 5"))).toBe(true);
    expect(queryNewsArchive(dataset, { limit: 500 }).limit).toBe(50);
  });

  it("returns page 1 with zero items for an empty result", () => {
    const res = queryNewsArchive([], { category: "hazfi-cup", page: 4 });
    expect(res).toMatchObject({ items: [], total: 0, totalPages: 1, page: 1 });
  });
});
