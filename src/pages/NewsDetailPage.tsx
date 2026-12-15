import React, { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { ArrowRight, Loader2, Tag, Clock } from "lucide-react";
import { getSafeImageUrl, formatStatNumber, formatCompactViews } from "../utils";
import { useSmartNavigate } from "../hooks/useSmartNavigate";
import ShareButton from "../components/ui/ShareButton";
import RichText from "../components/ui/RichText";
import { toPlainText } from "../shared/richText";
import AdSlot, { isAdActive } from "../components/AdSlot";
import type { AdItem } from "../types";

export default function NewsDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useSmartNavigate();
  const [article, setArticle] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [latestNews, setLatestNews] = useState<any[]>([]);
  const [latestLoading, setLatestLoading] = useState(true);
  const [newsEndAd, setNewsEndAd] = useState<AdItem | null>(null);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    setError(false);
    fetch(`/api/detail/news/${id}`)
      .then(res => {
        if (!res.ok) throw new Error("not found");
        return res.json();
      })
      .then(data => {
        if (data.success && data.data) {
          setArticle(data.data);
        } else {
          setError(true);
        }
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    if (!id) return;
    setLatestLoading(true);
    fetch(`/api/news/latest?current=${id}&limit=30`)
      .then(res => res.json())
      .then(data => {
        if (data.success && Array.isArray(data.data)) {
          setLatestNews(data.data);
        }
      })
      .catch(() => {})
      .finally(() => setLatestLoading(false));
  }, [id]);

  useEffect(() => {
    if (!id) return;
    fetch(`/api/detail/news/${id}/view`, { method: "POST" }).catch(() => {});
  }, [id]);

  // End-of-article ad slot (same on every news post): highest-priority
  // active slot ad with placement "news-end" (recommended 728x90).
  useEffect(() => {
    fetch("/api/ads")
      .then(res => res.json())
      .then((data: any) => {
        const list = Array.isArray(data) ? data : [];
        const hit = list
          .filter((ad: any) => ad && ad.type === "slot" && (ad.placement || "").toLowerCase().includes("news-end") && isAdActive(ad))
          .sort((a: any, b: any) => (b.priority || 0) - (a.priority || 0))[0];
        setNewsEndAd(hit || null);
      })
      .catch(() => {});
  }, []);

  const getPersianCategory = (cat: string) => {
    const map: Record<string, string> = {
      "pro-league": "لیگ برتر", "league-1": "لیگ آزادگان", "league-2": "لیگ دسته دو",
      "hazfi-cup": "جام حذفی",
      "legionnaires": "لژیونرها",
      "transfers": "نقل و انتقالات",
    };
    return map[cat] || "ورزشی";
  };

  const toRelativeDate = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      const now = new Date();
      const diffMs = now.getTime() - d.getTime();
      const diffMin = Math.floor(diffMs / 60000);
      if (diffMin < 1) return "همین لحظه";
      if (diffMin < 60) return `${formatStatNumber(diffMin)} دقیقه پیش`;
      const diffHr = Math.floor(diffMin / 60);
      if (diffHr < 24) return `${formatStatNumber(diffHr)} ساعت پیش`;
      const diffDay = Math.floor(diffHr / 24);
      if (diffDay < 7) return `${formatStatNumber(diffDay)} روز پیش`;
      return d.toLocaleDateString("fa-IR-u-nu-latn", { dateStyle: "short" });
    } catch {
      return "";
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-500" />
      </div>
    );
  }

  if (error || !article) {
    return (
      <div className="text-center py-20 space-y-4" dir="rtl">
        <h1 className="text-2xl font-bold text-white">خبر یافت نشد</h1>
        <p className="text-gray-400 text-sm">مورد مورد نظر شما وجود ندارد یا حذف شده است.</p>
        <Link to="/news" className="inline-flex items-center gap-2 text-emerald-400 hover:text-emerald-300 text-sm">
          <ArrowRight className="h-4 w-4" /> بازگشت به اخبار
        </Link>
      </div>
    );
  }

  const plainTitle = toPlainText(article.title) || "خبر";
  const plainSummary = toPlainText(article.summary) || plainTitle;

  return (
    <>
      <Helmet>
        <title>{plainTitle} | تب فوتبال</title>
        <meta name="description" content={plainSummary} />
        <link rel="canonical" href={`https://tabefotbal.ir/news/${id}`} />
        <meta property="og:type" content="article" />
        <meta property="og:title" content={plainTitle} />
        <meta property="og:description" content={plainSummary} />
        <meta property="og:image" content={getSafeImageUrl(article.image)} />
        <meta property="og:url" content={`https://tabefotbal.ir/news/${id}`} />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={plainTitle} />
        <meta name="twitter:description" content={plainSummary} />
        <meta name="twitter:image" content={getSafeImageUrl(article.image)} />
        <script type="application/ld+json">
          {JSON.stringify({
            "@context": "https://schema.org",
            "@type": "NewsArticle",
            "headline": plainTitle,
            "description": plainSummary,
            "image": getSafeImageUrl(article.image),
            "datePublished": article.createdAt,
            "dateModified": article.updatedAt || article.createdAt,
            "author": { "@type": "Organization", "name": "تب فوتبال", "url": "https://tabefotbal.ir" },
            "publisher": {
              "@type": "Organization",
              "name": "تب فوتبال",
              "logo": { "@type": "ImageObject", "url": "https://tabefotbal.ir/logo-512.png" },
            },
          })}
        </script>
      </Helmet>

      <div dir="rtl">
        <Link to="/news" className="mb-4 flex items-center gap-1.5 rounded-lg bg-gray-955 px-3.5 py-1.5 text-xs text-gray-350 border border-white/5 hover:bg-gray-900 hover:text-white transition w-fit">
          <ArrowRight className="h-4 w-4 text-red-500" />
          <span>بازگشت به اخبار</span>
        </Link>

        <article className="rounded-2xl bg-[#121215] border border-white/5 shadow-xl animate-in fade-in overflow-hidden">
          <header className="p-4 sm:p-6 pb-0 space-y-3.5">
            <span className="rounded bg-red-655 px-2.5 py-1 text-xs font-black text-white shadow shadow-red-950/30">
              {getPersianCategory(article.category)}
            </span>
            <h1 className="font-black text-xl sm:text-3xl text-white leading-snug"><RichText inline text={article.title} /></h1>
            <div className="flex flex-wrap items-center gap-4 text-xs text-gray-400 border-b border-white/5 pb-3">
              <span>{new Date(article.createdAt).toLocaleDateString("fa-IR-u-nu-latn", { dateStyle: "long" })}</span>
              <span>{formatCompactViews(article.viewCount ?? 0)} بازدید</span>
              <span className="mr-auto"><ShareButton title={plainTitle} /></span>
            </div>
          </header>

          <div className="grid gap-0 lg:grid-cols-12">
            {/* Main content column */}
            <div className="order-2 lg:col-span-8 p-4 sm:p-6 space-y-4">
              <blockquote className="border-r-4 border-red-655 bg-gradient-to-l from-red-500/[0.10] to-transparent p-4 rounded-l-xl text-slate-100 text-sm sm:text-base leading-loose text-justify shadow-[0_0_24px_-10px_rgba(239,68,68,0.45)]">
                <RichText inline text={article.summary} />
              </blockquote>
              <RichText
                text={article.content}
                className="text-gray-300 text-sm sm:text-base leading-loose text-justify"
              />

              {(article.read_more?.content || article.read_more?.content2 || (Array.isArray(article.read_more?.images) && article.read_more.images.length > 0)) && (
                <div className="border-t border-white/5 pt-5 space-y-5 animate-in fade-in">
                  {article.read_more?.content && (
                    <RichText
                      text={article.read_more.content}
                      className="text-gray-300 text-sm sm:text-base leading-loose text-justify"
                    />
                  )}
                  {Array.isArray(article.read_more?.images) && article.read_more.images.length === 1 && (
                    // Natural aspect ratio: tall phone photos must not be cropped
                    // into a fixed-height band.
                    <img loading="lazy" decoding="async" src={getSafeImageUrl(article.read_more.images[0])} alt={plainTitle} referrerPolicy="no-referrer" className="mx-auto block h-auto w-auto max-w-full rounded-xl border border-white/5 shadow-lg" />
                  )}
                  {Array.isArray(article.read_more?.images) && article.read_more.images.length > 1 && (
                    <div className="grid gap-3 sm:grid-cols-2 items-start">
                      {article.read_more.images.map((g: string, gi: number) => (
                        <img key={gi} loading="lazy" decoding="async" src={getSafeImageUrl(g)} alt={plainTitle} referrerPolicy="no-referrer" className="w-full h-auto rounded-xl border border-white/5 shadow-lg" />
                      ))}
                    </div>
                  )}
                  {article.read_more?.content2 && (
                    <RichText
                      text={article.read_more.content2}
                      className="text-gray-300 text-sm sm:text-base leading-loose text-justify"
                    />
                  )}
                </div>
              )}

              {/* End-of-article ad (all news posts) */}
              {newsEndAd && (
                <div className="pt-3" id="news-end-ad">
                  <AdSlot slot={newsEndAd} />
                </div>
              )}
            </div>

            {/* Mobile-only main image: title -> image -> body on small screens.
                DOM order is unchanged (h1 stays first for SEO); desktop keeps
                the sidebar image and never renders this copy. */}
            <div className="order-1 lg:hidden px-4 sm:px-6 pb-4">
              <div className="overflow-hidden rounded-xl bg-gray-950 border border-white/5 shadow-lg h-48 sm:h-64">
                <img loading="eager" decoding="async" src={getSafeImageUrl(article.image)} alt={plainTitle} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
              </div>
            </div>

            {/* Right sidebar - sticky */}
            <div className="order-3 lg:col-span-4 lg:border-r border-white/5">
              <div className="lg:sticky lg:top-20 p-4 sm:p-6 space-y-4">
                {/* Main image (desktop only; mobile uses the copy above the body) */}
                <div className="hidden lg:block overflow-hidden rounded-xl bg-gray-950 border border-white/5 shadow-lg sm:h-64 h-48">
                  <img loading="lazy" decoding="async" src={getSafeImageUrl(article.image)} alt={plainTitle} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                </div>

                {/* Gallery */}
                {Array.isArray(article.gallery) && article.gallery.length > 0 && (
                  <div className={`grid gap-3 ${article.gallery.length > 1 ? "grid-cols-2" : ""}`}>
                    {article.gallery.map((g: string, gi: number) => (
                      <figure key={gi} className={`overflow-hidden rounded-xl bg-gray-950 border border-white/5 shadow-lg ${article.gallery.length === 1 ? "p-2" : ""}`}>
                        <img loading="lazy" decoding="async" src={getSafeImageUrl(g)} alt={plainTitle} referrerPolicy="no-referrer"
                          className={article.gallery.length > 1 ? "h-28 w-full object-cover" : "mx-auto max-h-96 w-auto max-w-full rounded-lg"} />
                      </figure>
                    ))}
                  </div>
                )}

                {/* Tags */}
                {article.tags && article.tags.length > 0 && (
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                    <h2 className="font-bold text-xs text-white mb-2.5">برچسب‌ها</h2>
                    <div className="flex flex-wrap gap-1.5">
                      {article.tags.map((tag: string) => (
                        <Link
                          key={tag}
                          to={`/news?tag=${encodeURIComponent(tag)}`}
                          className="rounded-lg bg-gray-950 px-2.5 py-1 text-[11px] font-semibold text-slate-200 border border-white/10 hover:bg-red-500/15 hover:text-red-200 hover:border-red-500/40 hover:shadow-[0_0_12px_rgba(239,68,68,0.4)] transition inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Tag className="h-2.5 w-2.5" />{tag}
                        </Link>
                      ))}
                    </div>
                  </div>
                )}

                {/* Latest News */}
                <div className={`rounded-xl border border-white/10 bg-white/[0.02] ${!article.read_more?.content && !article.read_more?.content2 ? "max-h-[calc(100vh-22rem)] overflow-y-auto" : ""}`}>
                  <h2 className="font-bold text-xs text-white p-4 pb-0">آخرین اخبار</h2>
                  {latestLoading ? (
                    <div className="flex items-center justify-center py-6">
                      <Loader2 className="h-5 w-5 animate-spin text-emerald-500/50" />
                    </div>
                  ) : latestNews.length > 0 ? (
                    <div className="divide-y divide-white/[0.03]">
                      {latestNews.map((item: any) => (
                        <Link
                          key={item.id}
                          to={`/news/${item.id}`}
                          className="flex items-start gap-2 px-4 py-2.5 border-r-2 border-transparent hover:border-red-500/60 hover:bg-red-500/[0.05] transition group cursor-pointer"
                        >
                          <Clock className="h-3 w-3 text-slate-500 mt-0.5 shrink-0 group-hover:text-red-400" />
                          <div className="min-w-0">
                            <p className="text-[12px] text-slate-200 group-hover:text-red-300 transition line-clamp-2 leading-relaxed">
                              <RichText inline text={item.title} />
                            </p>
                            <span className="text-[10px] text-slate-500 mt-0.5 block">
                              {toRelativeDate(item.createdAt)}
                            </span>
                          </div>
                        </Link>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-gray-600 text-center py-6">خبری یافت نشد</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </article>
      </div>
    </>
  );
}
