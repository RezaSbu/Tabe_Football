import React, { useEffect, useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import NewsCard from "../components/NewsCard";
import NewsPagination from "../components/NewsPagination";
import { SkeletonGrid } from "../components/ui/Skeleton";
import EmptyState from "../components/ui/EmptyState";
import { NewsItem } from "../types";
import { useNewsArchive } from "../hooks/useNewsArchive";
import { useNewsPageParam } from "../hooks/useNewsPageParam";

interface NewsPageProps {
  newsCategoryFilter: string;
  setNewsCategoryFilter: (filter: string) => void;
  newsSearch: string;
  setNewsSearch: (search: string) => void;
  setActiveArticle: (article: NewsItem) => void;
}

export default function NewsPage({
  newsCategoryFilter,
  setNewsCategoryFilter,
  newsSearch,
  setNewsSearch,
  setActiveArticle,
}: NewsPageProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { page, setPage, clearPage } = useNewsPageParam();
  const archive = useNewsArchive({
    category: newsCategoryFilter,
    search: newsSearch,
    page,
    debounceMs: 350,
  });

  useEffect(() => {
    const tag = searchParams.get("tag");
    if (tag) {
      setNewsSearch(tag);
      clearPage();
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setNewsSearch, clearPage, setSearchParams]);

  // Reset to the first page when the filter or the search text actually
  // changes (not on initial mount, so ?page=N direct links still work).
  const prevQuery = useRef({ category: newsCategoryFilter, search: newsSearch });
  useEffect(() => {
    const prev = prevQuery.current;
    if (prev.category !== newsCategoryFilter || prev.search !== newsSearch) {
      prevQuery.current = { category: newsCategoryFilter, search: newsSearch };
      clearPage();
    }
  }, [newsCategoryFilter, newsSearch, clearPage]);

  // If the requested page is beyond the last page, the server clamps it and
  // we mirror that page back into the URL.
  useEffect(() => {
    if (!archive.loading && !archive.error && archive.requestedPage === page && archive.page !== page) {
      setPage(archive.page, { replace: true });
    }
  }, [archive.loading, archive.error, archive.requestedPage, archive.page, page, setPage]);

  const loading = archive.loading;
  const loadError = archive.error;
  const items = archive.items;


  return (
    <div className="space-y-6 animate-in fade-in" dir="rtl">
      <style>{`
        .news-hero-glow {
          background: radial-gradient(circle at top right, rgba(239, 68, 68, 0.08) 0%, transparent 60%);
        }
      `}</style>
      <div className="rounded-2xl border border-white/5 bg-gradient-to-l from-red-950/10 via-gray-900 to-gray-900 p-6 relative overflow-hidden news-hero-glow">
        <h2 className="font-black text-2xl text-white flex items-center gap-2">
          <span className="w-1.5 h-6 bg-red-655 rounded-sm" />
          <span>آرشیو جامع اخبار و تحلیل‌های ورزشی فوتبال ایران</span>
        </h2>
        <p className="text-xs text-gray-400 mt-1.5 leading-relaxed">
          پوشش زنده و تحلیل داغ‌ترین شایعات نقل و انتقالاتی، وضعیت لژیونرهای ملی‌پوش در خارج از کشور و رویدادهای دربی پایتخت.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center bg-[#121215] p-4 rounded-2xl border border-white/5">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "all", label: "همه موضوعات" },
            { id: "pro-league", label: "لیگ برتر" },
            { id: "league-1", label: "لیگ یک" },
            { id: "league-2", label: "لیگ دو" },
            { id: "hazfi-cup", label: "جام حذفی" },
            // { id: "futsal", label: "فوتسال" },   // [آرشیو] بخش فوتسال از UI عمومی مخفی شده
            { id: "other", label: "سایر موضوعات" }
          ].map((cat) => (
            <button
              key={cat.id}
              onClick={() => setNewsCategoryFilter(cat.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-black transition relative ${
                newsCategoryFilter === cat.id
                  ? "bg-red-655 text-white shadow shadow-red-950/40"
                  : "bg-gray-950 text-gray-400 hover:text-white border border-white/5"
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="w-full sm:w-72 relative">
          <input
            type="text"
            dir="rtl"
            placeholder="جستجو کلمات کلیدی، تگ یا نام بازیکن..."
            value={newsSearch}
            onChange={(e) => setNewsSearch(e.target.value)}
            className="w-full rounded-xl bg-gray-950 px-4 py-2 text-xs text-white placeholder-slate-600 border border-white/5 focus:outline-none focus:border-red-650 font-bold"
          />
        </div>
      </div>

      {loading ? (
        <SkeletonGrid count={6} />
      ) : loadError ? (
        <EmptyState
          icon="search"
          title="خطا در دریافت خبرها"
          hint="اتصال را بررسی کنید و دوباره تلاش کنید."
          actionLabel="تلاش مجدد"
          onAction={() => window.location.reload()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon="search"
          title="خبری با این فیلتر پیدا نشد"
          hint="فیلتر یا عبارت جستجو را تغییر دهید."
        />
      ) : (
        <>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => (
              <Link
                key={item.id}
                to={`/news/${item.id}`}
                onClick={() => {
                  setActiveArticle(item);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="block cursor-pointer"
              >
                <NewsCard newsItem={item} onClick={() => {}} onTagClick={(tag) => setNewsSearch(tag)} />
              </Link>
            ))}
          </div>

          <NewsPagination
            page={archive.page}
            totalPages={archive.totalPages}
            total={archive.total}
            onPage={(p) => setPage(p)}
          />
        </>
      )}

    </div>
  );
}
