import { useEffect, useState } from "react";
import { NEWS_PAGE_SIZE } from "../shared/newsCategory";
import { NewsItem } from "../types";

export interface UseNewsArchiveOptions {
  category?: string;
  search?: string;
  page: number;
  debounceMs?: number;
  enabled?: boolean;
}

export interface NewsArchiveState {
  items: NewsItem[];
  total: number;
  totalPages: number;
  page: number;
  /** Page that was actually requested to produce this state. */
  requestedPage: number;
  loading: boolean;
  error: boolean;
}

/**
 * Shared server-side news archive fetch for the "latest news" page and the
 * dedicated league news tabs. Both send identical page/limit/category params
 * to /api/news, so they receive the same ids, order and totals.
 */
export function useNewsArchive({
  category = "all",
  search = "",
  page,
  debounceMs = 0,
  enabled = true,
}: UseNewsArchiveOptions): NewsArchiveState {
  const [state, setState] = useState<NewsArchiveState>(() => ({
    items: [],
    total: 0,
    totalPages: 1,
    page,
    requestedPage: page,
    loading: enabled,
    error: false,
  }));

  useEffect(() => {
    if (!enabled) {
      setState((prev) => (prev.loading || prev.error ? { ...prev, loading: false, error: false } : prev));
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setState((prev) => ({ ...prev, loading: true, error: false, requestedPage: page }));

    const run = () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(NEWS_PAGE_SIZE),
        category: String(category || "all"),
      });
      if (search.trim()) params.set("q", search);

      fetch(`/api/news?${params.toString()}`, { signal: controller.signal })
        .then((res) => {
          if (!res.ok) throw new Error("news fetch failed");
          return res.json();
        })
        .then((data) => {
          if (cancelled) return;
          if (!data?.success) throw new Error("news fetch failed");
          setState({
            items: Array.isArray(data.items) ? (data.items as NewsItem[]) : [],
            total: Number(data.total) || 0,
            totalPages: Math.max(1, Number(data.totalPages) || 1),
            page: Number(data.page) || 1,
            requestedPage: page,
            loading: false,
            error: false,
          });
        })
        .catch((err: any) => {
          if (cancelled || err?.name === "AbortError") return;
          setState((prev) => ({ ...prev, loading: false, error: true, requestedPage: page }));
        });
    };

    const timer = debounceMs > 0 ? setTimeout(run, debounceMs) : null;
    if (timer === null) run();

    return () => {
      cancelled = true;
      controller.abort();
      if (timer !== null) clearTimeout(timer);
    };
  }, [category, search, page, debounceMs, enabled]);

  return state;
}
