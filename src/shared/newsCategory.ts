// Single source of truth for news category matching. Used by the server
// /api/news endpoint (the "latest news" archive) and any client surface that
// filters in memory, so a league's dedicated news and its archive filter can
// never diverge.

export const NEWS_PAGE_SIZE = 20;

export const MAIN_NEWS_CATEGORIES = ["pro-league", "league-1", "league-2", "hazfi-cup"] as const;

export interface NewsCategoryLike {
  category?: string | null;
  tags?: unknown[] | null;
}

/**
 * Rules (preserved from the archive API):
 * - "all": every article.
 * - "other": anything not in a main league category.
 * - a league category: the article's `category` equals it, or an exact tag
 *   matches the category slug. Persian tag keywords are NOT used here; the
 *   category field is authoritative and tag heuristics caused dedicated league
 *   pages and the archive filter to disagree.
 */
export function matchesNewsCategory(item: NewsCategoryLike | null | undefined, category?: string | null): boolean {
  if (!item) return false;
  const cat = String(category || "all");
  if (cat === "all") return true;
  const itemCategory = String(item.category || "");
  const tags = Array.isArray(item.tags) ? item.tags : [];
  const tagMatches = tags.some((tag) => String(tag) === cat);
  if (cat === "other") return !(MAIN_NEWS_CATEGORIES as readonly string[]).includes(itemCategory) || tagMatches;
  return itemCategory === cat || tagMatches;
}

export function parseNewsPageParam(value: string | null | undefined): number {
  const n = parseInt(String(value ?? ""), 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}
