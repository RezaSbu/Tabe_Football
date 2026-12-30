import { formatStatNumber } from "../utils";

interface NewsPaginationProps {
  page: number;
  totalPages: number;
  total: number;
  onPage: (page: number) => void;
  /** Noun shown in the status line ("N news" / "N movements"). */
  itemLabel?: string;
  /** Accessible name used in prev/next aria-labels. */
  ariaLabel?: string;
}

/**
 * Shared pagination controls used by the latest-news archive, every dedicated
 * league news tab, and the recorded-movements feed. Shows a 5-page window
 * around the current page (same behavior as the original latest-news pager),
 * prev/next, and the "page X of Y — N items" status line.
 */
export default function NewsPagination({
  page,
  totalPages,
  total,
  onPage,
  itemLabel = "خبر",
  ariaLabel = "اخبار",
}: NewsPaginationProps) {
  const lastPage = Math.max(1, totalPages);
  const current = Math.min(Math.max(1, page), lastPage);
  const start = Math.max(1, Math.min(current - 2, Math.max(1, lastPage - 4)));
  const end = Math.min(lastPage, start + 4);
  const windowPages: number[] = [];
  for (let p = start; p <= end; p++) windowPages.push(p);

  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5 pt-2" dir="rtl">
      <button
        type="button"
        onClick={() => onPage(Math.max(1, current - 1))}
        disabled={current <= 1}
        aria-label={`صفحه قبلی ${ariaLabel}`}
        className="rounded-xl px-3 py-1.5 text-xs font-black bg-gray-950 text-gray-300 border border-white/5 hover:text-white disabled:opacity-40 disabled:cursor-default transition"
      >
        قبلی
      </button>
      {windowPages[0] > 1 && <span className="text-[11px] text-slate-500 px-1">...</span>}
      {windowPages.map((p) => (
        <button
          type="button"
          key={p}
          onClick={() => onPage(p)}
          aria-current={p === current ? "page" : undefined}
          className={`min-w-8 rounded-xl px-2.5 py-1.5 text-xs font-black font-mono transition ${
            p === current
              ? "bg-red-655 text-white shadow shadow-red-950/40"
              : "bg-gray-950 text-gray-400 hover:text-white border border-white/5"
          }`}
        >
          {formatStatNumber(p)}
        </button>
      ))}
      {windowPages[windowPages.length - 1] < lastPage && (
        <span className="text-[11px] text-slate-500 px-1">...</span>
      )}
      <button
        type="button"
        onClick={() => onPage(Math.min(lastPage, current + 1))}
        disabled={current >= lastPage}
        aria-label={`صفحه بعدی ${ariaLabel}`}
        className="rounded-xl px-3 py-1.5 text-xs font-black bg-gray-950 text-gray-300 border border-white/5 hover:text-white disabled:opacity-40 disabled:cursor-default transition"
      >
        بعدی
      </button>
      <span className="w-full text-center text-[11px] text-slate-500 font-bold mt-1">
        صفحه {formatStatNumber(current)} از {formatStatNumber(lastPage)} ــ {formatStatNumber(total)} {itemLabel}
      </span>
    </div>
  );
}
