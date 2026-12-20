import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { parseNewsPageParam } from "../shared/newsCategory";

/**
 * Keeps the news page number in the URL (?page=N) so refresh, direct links
 * and browser back/forward restore the exact page. Page 1 is represented by
 * omitting the param to keep canonical URLs clean.
 */
export function useNewsPageParam() {
  const [searchParams, setSearchParams] = useSearchParams();
  const page = parseNewsPageParam(searchParams.get("page"));

  const setPage = useCallback(
    (nextPage: number, options?: { replace?: boolean }) => {
      const normalized = Math.max(1, Math.floor(Number(nextPage) || 1));
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (normalized <= 1) next.delete("page");
          else next.set("page", String(normalized));
          return next;
        },
        { replace: options?.replace }
      );
    },
    [setSearchParams]
  );

  const clearPage = useCallback(() => {
    setSearchParams(
      (prev) => {
        if (!prev.has("page")) return prev;
        const next = new URLSearchParams(prev);
        next.delete("page");
        return next;
      },
      { replace: true }
    );
  }, [setSearchParams]);

  return { page, setPage, clearPage };
}
