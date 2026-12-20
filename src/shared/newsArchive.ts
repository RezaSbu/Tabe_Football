import { compareNewsNewestFirst } from "./newsSort";
import { matchesNewsCategory, NEWS_PAGE_SIZE } from "./newsCategory";
import { toPlainText } from "./richText";

export interface NewsArchiveQuery {
  category?: string;
  q?: string;
  page?: number | string;
  limit?: number | string;
}

export interface NewsArchiveItem {
  id: any;
  title: any;
  summary: any;
  image: any;
  category: any;
  tags: string[];
  viewCount: number;
  createdAt: any;
}

export interface NewsArchiveResult {
  items: NewsArchiveItem[];
  total: number;
  totalPages: number;
  page: number;
  limit: number;
}

/**
 * Server-side news archive query: category filter → text search → newest-first
 * sort (shared comparator with id tiebreak) → page slice → card projection.
 * Pure so the API route and tests run the exact same logic.
 */
export function queryNewsArchive(newsItems: any[], query: NewsArchiveQuery = {}): NewsArchiveResult {
  const requestedPage = Math.max(parseInt(String(query.page)) || 1, 1);
  const limit = Math.min(Math.max(parseInt(String(query.limit)) || NEWS_PAGE_SIZE, 1), 50);
  const category = String(query.category || "all");
  const q = String(query.q || "").trim().toLowerCase();

  const filtered = (Array.isArray(newsItems) ? newsItems : []).filter((item: any) => {
    if (!item) return false;
    if (!matchesNewsCategory(item, category)) return false;
    if (!q) return true;
    return (
      toPlainText(item.title).toLowerCase().includes(q) ||
      toPlainText(item.summary).toLowerCase().includes(q) ||
      toPlainText(item.content).toLowerCase().includes(q) ||
      (Array.isArray(item.tags) && item.tags.some((t: any) => String(t || "").toLowerCase().includes(q)))
    );
  });

  filtered.sort(compareNewsNewestFirst);

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(requestedPage, totalPages);
  const items = filtered
    .slice((safePage - 1) * limit, safePage * limit)
    .map((n: any) => ({
      id: n.id,
      title: n.title,
      summary: n.summary,
      image: n.image,
      category: n.category,
      tags: Array.isArray(n.tags) ? n.tags : [],
      viewCount: n.viewCount || 0,
      createdAt: n.createdAt,
    }));

  return { items, total, totalPages, page: safePage, limit };
}
