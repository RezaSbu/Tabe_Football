import React, { useState } from "react";
import { TransferItem, NewsItem } from "../types";
import { Shuffle, ArrowLeft, Calendar, Search, ArrowDownLeft, ArrowUpRight, Shield, Eye, Tag } from "lucide-react";
import TeamLogo from "./TeamLogo";
import ClubMovementsList from "./ClubMovementsList";
import EmptyState from "./ui/EmptyState";
import { formatJalaliDate, formatStatNumber, getSafeImageUrl } from "../utils";
import type { TeamBoardEntry } from "../shared/movementBoard";

interface TransfersListProps {
  transfers: TransferItem[];
  teams?: any[];
  onSelectNews?: (news: NewsItem) => void;
  onSelectTransfer?: (transferId: string) => void;
  initialSearchQuery?: string;
  initialTransferTag?: string;
}

const TEAM_PILL_LIMIT = 12;

function TeamMovementPills({ items, tone }: { items: TeamBoardEntry[]; tone: "in" | "out" }) {
  const [expanded, setExpanded] = useState(false);
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) {
    return (
      <p className="text-[10px] text-slate-500 font-medium italic">
        {tone === "in" ? "بدون ورودی جدید" : "بدون جدایی رسمی"}
      </p>
    );
  }
  const visible = expanded ? list : list.slice(0, TEAM_PILL_LIMIT);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2.5 text-xs">
        {visible.map((p) => (
          <span
            key={p.id}
            title={p.movementDate ? formatJalaliDate(p.movementDate) : undefined}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border shadow-sm transition hover:scale-[1.02] ${
              tone === "in"
                ? "bg-emerald-950/20 border-emerald-500/30 text-emerald-300"
                : "bg-rose-950/20 border-rose-500/30 text-rose-300"
            }`}
          >
            {p.playerImage ? (
              <img
                loading="lazy"
                decoding="async"
                src={getSafeImageUrl(p.playerImage)}
                alt={p.playerName}
                referrerPolicy="no-referrer"
                className="w-7 h-7 rounded-full object-cover border border-white/10"
              />
            ) : (
              <span className={`w-2 h-2 rounded-full inline-block ${tone === "in" ? "bg-emerald-400" : "bg-rose-500"}`} />
            )}
            <span className="text-white font-extrabold text-sm">{p.playerName || "نامشخص"}</span>
            {tone === "in" && p.fromTeam && (
              <span className="text-[10px] opacity-65 font-medium">({p.fromTeam})</span>
            )}
            {tone === "out" && p.toTeam && (
              <span className="text-[10px] opacity-65 font-medium">({p.toTeam})</span>
            )}
          </span>
        ))}
      </div>
      {list.length > TEAM_PILL_LIMIT && (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="min-h-[36px] px-1 text-[10px] font-bold text-slate-400 hover:text-emerald-400 transition cursor-pointer"
        >
          {expanded ? "نمایش کمتر" : `مشاهده همه (${formatStatNumber(list.length)})`}
        </button>
      )}
    </div>
  );
}

export default function TransfersList({ transfers, teams = [], onSelectNews, onSelectTransfer, initialSearchQuery = "", initialTransferTag = "" }: TransfersListProps) {
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const [viewMode, setViewMode] = useState<"team" | "movements">("team");
  const [leagueFilter, setLeagueFilter] = useState<"all" | "pro-league" | "league-1" | "league-2">("all");
  const [boardTeams, setBoardTeams] = useState<any[]>([]);
  const [boardSeasons, setBoardSeasons] = useState<any[]>([]);
  const [boardDefaultSeasonId, setBoardDefaultSeasonId] = useState<string>("all");
  const [boardResolvedSeasonId, setBoardResolvedSeasonId] = useState<string>("");
  // Empty string means "use the server default (active season)".
  const [boardSeasonFilter, setBoardSeasonFilter] = useState<string>("");
  // Empty string means "use the server default (current half of the season)".
  const [boardHalfFilter, setBoardHalfFilter] = useState<string>("");
  const [boardResolvedHalf, setBoardResolvedHalf] = useState<string>("first");
  const [boardHalfCutoff, setBoardHalfCutoff] = useState<string | null>(null);
  const [boardLoading, setBoardLoading] = useState(false);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [boardReloadTick, setBoardReloadTick] = useState(0);

  React.useEffect(() => {
    setSearchQuery(initialSearchQuery);
  }, [initialSearchQuery]);

  React.useEffect(() => {
    if (initialTransferTag) setSearchQuery(initialTransferTag);
  }, [initialTransferTag]);

  // Team dashboard is a read-only projection of the movement ledger. Refetch
  // whenever the tab is opened or the season changes so new ledger entries
  // show up without any manual admin editing.
  React.useEffect(() => {
    if (viewMode !== "team") return;
    let cancelled = false;
    const controller = new AbortController();
    setBoardLoading(true);
    const params = new URLSearchParams();
    if (boardSeasonFilter) params.set("seasonId", boardSeasonFilter);
    if (boardHalfFilter) params.set("half", boardHalfFilter);
    const qs = params.toString();
    fetch(`/api/team-transfers${qs ? `?${qs}` : ""}`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error("team transfers fetch failed");
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        setBoardTeams(Array.isArray(data.teams) ? data.teams : []);
        setBoardSeasons(Array.isArray(data.seasons) ? data.seasons : []);
        setBoardDefaultSeasonId(String(data.defaultSeasonId || "all"));
        setBoardResolvedSeasonId(String(data.seasonId || ""));
        setBoardResolvedHalf(data.half === "second" ? "second" : "first");
        setBoardHalfCutoff(data.halfSeasonCutoff ? String(data.halfSeasonCutoff) : null);
        setBoardError(null);
      })
      .catch((err) => {
        if (cancelled || err?.name === "AbortError") return;
        setBoardError("دریافت پیشخوان تیمی ناموفق بود.");
      })
      .finally(() => {
        if (!cancelled) setBoardLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [viewMode, boardSeasonFilter, boardHalfFilter, boardReloadTick]);

  // Phase-4: memoize heavy per-render computations
  const teamLogosMap = React.useMemo(() => {
    const map: Record<string, string> = {};
    teams.forEach((t: any) => { if (t.name) map[t.name] = t.logo || "🛡️"; });
    return map;
  }, [teams]);

  const uniqueTeamNames = React.useMemo(() => {
    const names = new Set<string>();
    transfers.forEach((t) => {
      if (t.fromTeam && t.fromTeam !== "آزاد" && t.fromTeam !== "دیگر" && t.fromTeam !== "نامشخص") names.add(t.fromTeam);
      if (t.toTeam && t.toTeam !== "آزاد" && t.toTeam !== "دیگر" && t.toTeam !== "نامشخص") names.add(t.toTeam);
    });
    return names;
  }, [transfers]);

  const allTeamsMap = React.useMemo(() => {
    const map = new Map<string, { incomings: TransferItem[]; outgoings: TransferItem[] }>();
    uniqueTeamNames.forEach((n) => map.set(n, { incomings: [], outgoings: [] }));
    transfers.forEach((t) => {
      if (t.toTeam && map.has(t.toTeam)) map.get(t.toTeam)!.incomings.push(t);
      if (t.fromTeam && map.has(t.fromTeam)) map.get(t.fromTeam)!.outgoings.push(t);
    });
    return map;
  }, [uniqueTeamNames, transfers]);

  const filteredTransfers = React.useMemo(() => {
    if (!searchQuery) return transfers;
    const q = searchQuery.toLowerCase();
    return transfers.filter((t) =>
      (t.playerName || "").toLowerCase().includes(q) ||
      (t.fromTeam || "").toLowerCase().includes(q) ||
      (t.toTeam || "").toLowerCase().includes(q) ||
      (t.position || "").toLowerCase().includes(q) ||
      (t.tags || []).some((tag: string) => tag.toLowerCase().includes(q))
    );
  }, [transfers, searchQuery]);

  const filteredTeams = React.useMemo(() => {
    const arr = Array.from(uniqueTeamNames);
    if (!searchQuery) return arr;
    const q = searchQuery.toLowerCase();
    return arr.filter((teamName) => {
      const incomings = allTeamsMap.get(teamName)?.incomings || [];
      const outgoings = allTeamsMap.get(teamName)?.outgoings || [];
      return teamName.toLowerCase().includes(q) ||
        incomings.some((t) => (t.playerName || "").toLowerCase().includes(q) || (t.tags || []).some((tag: string) => tag.toLowerCase().includes(q))) ||
        outgoings.some((t) => (t.playerName || "").toLowerCase().includes(q) || (t.tags || []).some((tag: string) => tag.toLowerCase().includes(q)));
    });
  }, [uniqueTeamNames, allTeamsMap, searchQuery]);

  const boardSeasonOptions = React.useMemo(() => {
    const seen = new Set<string>();
    return boardSeasons.filter((s: any) => {
      if (!s?.id || seen.has(String(s.id))) return false;
      seen.add(String(s.id));
      return true;
    });
  }, [boardSeasons]);

  const boardSeasonValue = boardSeasonFilter || boardResolvedSeasonId || boardDefaultSeasonId || "all";
  const boardHalfValue = boardHalfFilter || boardResolvedHalf || "first";

  const filteredTeamTransfers = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return boardTeams.filter((item: any) => {
      if (!item) return false;
      if (leagueFilter !== "all" && (item.league || "pro-league") !== leagueFilter) return false;
      if (!q) return true;
      const nameMatches = item.teamName ? String(item.teamName).toLowerCase().includes(q) : false;
      const incMatches = Array.isArray(item.incomings) && item.incomings.some((p: any) => String(p.playerName || "").toLowerCase().includes(q));
      const outMatches = Array.isArray(item.outgoings) && item.outgoings.some((p: any) => String(p.playerName || "").toLowerCase().includes(q));
      return nameMatches || incMatches || outMatches;
    });
  }, [boardTeams, leagueFilter, searchQuery]);

  const getLeagueLabel = (league: string) => {
    if (league === "league-1") return "لیگ یک";
    if (league === "league-2") return "لیگ دو";
    return "لیگ برتر";
  };

  const handleSelectTransfer = (item: TransferItem) => {
    if (onSelectTransfer) {
      onSelectTransfer(String(item.id));
      return;
    }
    if (!onSelectNews) return;
    const desc = item.description || item.details || "";
    if (!desc || desc.trim() === "") return;

    const newsItem: NewsItem = {
      id: `transfer-det-${item.id}`,
      title: `رسمی؛ بمب نقل و انتقالات: ${item.playerName} به ${item.toTeam} پیوست`,
      summary: `جزییات کامل نقل مکان ستاره فوتبال ایران: انتقال رسمی ${item.playerName} در پست تخصصی ${item.position || "فوتبالیست"} با نوع توافق ${item.type || "دائمی"}.`,
      content: desc,
      image: item.playerImage || item.player_image || item.image || "https://images.unsplash.com/photo-1540747737956-378724044602?auto=format&fit=crop&q=80&w=800",
      category: "transfers",
      createdAt: item.createdAt || item.created_at || (item.date ? `${item.date}T12:00:00.000Z` : new Date().toISOString()),
      viewCount: item.viewCount || 0,
      tags: (item.tags && item.tags.length > 0) ? item.tags : [item.playerName, item.fromTeam, item.toTeam, "نقل و انتقالات"]
    };
    onSelectNews(newsItem);
  };

  return (
    <div className="rounded-2xl bg-[#121215] p-4 border border-white/5 shadow-xl" dir="rtl" id="transfers-list-box">
      {/* Top Header & Search Panel */}
      <div className="mb-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-center border-b border-white/[0.04] pb-4">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <Shuffle className="h-5 w-5 text-emerald-400 animate-pulse" />
            <h2 className="font-bold text-lg text-white">بازار و پیشخوان نقل و انتقالات</h2>
          </div>

          {/* Toggle Switches */}
          {/* ======================================================================
              [غیرفعال‌سازی موقت «نقل و انتقالات بازیکن‌محور» از سایت]
              طبق درخواست، نمایش بازیکن‌محور فعلاً حذف شده؛ دیتابیس و بک‌اند دست‌نخورده.
              «جابه‌جایی‌های ثبت‌شده» از دفتر رسمی انتقال باشگاه‌ها می‌خواند و
              هیچ ارتباطی با اخبار نقل و انتقالات (transfers) ندارد.
              ====================================================================== */}
          <div className="flex bg-[#0a0a0c] p-1 rounded-xl border border-white/5 select-none self-start">
            <button
              onClick={() => setViewMode("team")}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all duration-150 cursor-pointer ${
                viewMode === "team"
                  ? "bg-emerald-500 text-black shadow font-black"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              پیشخوان تیمی
            </button>
            <button
              onClick={() => setViewMode("movements")}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all duration-150 cursor-pointer ${
                viewMode === "movements"
                  ? "bg-emerald-500 text-black shadow font-black"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              جابه‌جایی‌های ثبت‌شده
            </button>
          </div>
        </div>
        
        <div className="relative w-full sm:w-64">
          <input
            type="text"
            placeholder={viewMode === "movements" ? "جستجوی بازیکن، مربی یا تیم..." : "جستجوی تیم یا بازیکن..."}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-xl bg-[#0a0a0c] px-3 py-1.5 pr-8 text-xs text-white placeholder-slate-500 border border-white/5 focus:outline-none focus:border-emerald-500"
          />
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
        </div>
      </div>

      {/* ==========================================================================
          [غیرفعال‌سازی موقت رندر «بازیکن‌محور»]
          برای بازگردانی، کل این بلوک (از این کامنت تا انتهای آن) را از کامنت خارج کنید.
          ========================================================================== */}
      {/* RENDER VIEW: PLAYER-CENTRIC */}
      {/* {viewMode === "player" && ( */}
      {/*   filteredTransfers.length === 0 ? ( */}
      {/*     <div className="text-center py-8 text-gray-500 text-sm"> */}
      {/*       هیچ نقل و انتقالی با فیلتر شما پیدا نشد. */}
      {/*     </div> */}
      {/*   ) : ( */}
      {/*     <div className="grid gap-3 sm:grid-cols-2"> */}
      {/*       {filteredTransfers.map((item) => { */}
      {/*         const hasDesc = !!((item.description || item.details) && (item.description || item.details)!.trim() !== ""); */}
      {/*         return ( */}
      {/*           <div  */}
      {/*             key={item.id}  */}
      {/*             onClick={() => hasDesc && handleSelectTransfer(item)} */}
      {/*             className={`flex flex-col gap-3 rounded-xl bg-[#0a0a0c] p-4 border border-white/5 transition-all relative overflow-hidden ${ */}
      {/*               hasDesc  */}
      {/*                 ? "hover:border-emerald-500/40 hover:bg-white/[0.01] cursor-pointer group"  */}
      {/*                 : "opacity-85" */}
      {/*             }`} */}
      {/*             title={hasDesc ? "برای جزئیات بیشتر و اخبار اختصاصی کلیک کنید" : undefined} */}
      {/*           > */}
      {/*             {hasDesc && ( */}
      {/*               <div className="absolute top-0 left-0 bg-emerald-500/10 text-emerald-400 text-[9px] px-2 py-0.5 rounded-br font-bold border-r border-b border-white/5 opacity-0 group-hover:opacity-100 transition duration-200"> */}
      {/*                 مشاهده تحلیل انتقال */}
      {/*               </div> */}
      {/*             )} */}
      {/*             <div className="flex items-center justify-between border-b border-white/5 pb-2.5"> */}
      {/*               <div className="flex items-center gap-2"> */}
      {/*                 <span className="flex h-7 w-7 items-center justify-center rounded bg-[#121215] border border-white/5 text-sm" role="img" aria-label="player-icon"> */}
      {/*                   🏃‍♂️ */}
      {/*                 </span> */}
      {/*                 <div> */}
      {/*                   <h4 className="font-black text-sm text-white group-hover:text-emerald-400 transition">{item.playerName}</h4> */}
      {/*                   <p className="text-[10px] text-slate-400 mt-0.5">{item.position || "بازیکن فوتبال"}</p> */}
      {/*                 </div> */}
      {/*               </div> */}
      {/*               <span className="rounded bg-emerald-950/40 px-2 py-0.5 text-[10px] font-bold text-emerald-400 border border-emerald-900/40"> */}
      {/*                 {item.type || "دائمی"} */}
      {/*               </span> */}
      {/*             </div> */}
      {/*             <div className="flex items-center justify-between py-1 bg-[#121215]/35 rounded p-2 border border-white/5"> */}
      {/*               <div className="flex w-5/12 flex-col text-right"> */}
      {/*                 <span className="text-[10px] text-slate-500 font-semibold mb-0.5">باشگاه سابق</span> */}
      {/*                 <span className="text-xs font-bold text-slate-300 truncate">{item.fromTeam}</span> */}
      {/*               </div> */}
      {/*               <div className="flex w-2/12 items-center justify-center"> */}
      {/*                 <div className="relative flex h-7 w-7 items-center justify-center rounded-full bg-[#121215] text-emerald-400 border border-white/10 shadow group-hover:rotate-180 transition-transform duration-350"> */}
      {/*                   <ArrowLeft className="h-4 w-4" /> */}
      {/*                 </div> */}
      {/*               </div> */}
      {/*               <div className="flex w-5/12 flex-col text-left"> */}
      {/*                 <span className="text-[10px] text-slate-500 font-semibold mb-0.5 text-left">باشگاه جدید</span> */}
      {/*                 <span className="text-xs font-bold text-white truncate text-left">{item.toTeam}</span> */}
      {/*               </div> */}
      {/*             </div> */}
      {/*             <div className="flex items-center justify-between text-[10px] text-slate-500 pt-1"> */}
      {/*               <div className="flex items-center gap-1"> */}
      {/*                 <Calendar className="h-3 w-3 text-slate-600" /> */}
      {/*                 <span>ثبت رسمی: {item.date}</span> */}
      {/*               </div> */}
      {/*               <span className="font-bold text-slate-400 bg-[#121215] px-2.5 py-0.5 rounded border border-white/5"> */}
      {/*                 مبلغ: <span className="text-emerald-400 font-mono font-bold">{item.fee || "توافقی"}</span> */}
      {/*               </span> */}
      {/*             </div> */}
      {/*             <div className="flex items-center justify-between border-t border-white/5 pt-2 mt-1"> */}
      {/*               <span className="flex items-center gap-1 text-[10px] text-slate-500"> */}
      {/*                 <Eye className="h-2.5 w-2.5" /> */}
      {/*                 {(item.viewCount || 0).toLocaleString("fa-IR")} بازدید */}
      {/*               </span> */}
      {/*               {item.tags && item.tags.length > 0 && ( */}
      {/*                 <div className="flex flex-wrap gap-1 justify-end"> */}
      {/*                   {item.tags.slice(0, 3).map((tag: string) => ( */}
      {/*                     <button */}
      {/*                       key={tag} */}
      {/*                       onClick={(e) => { e.stopPropagation(); setSearchQuery(tag); }} */}
      {/*                       className="rounded-lg bg-[#121215] px-1.5 py-0.5 text-[9px] text-slate-400 border border-white/5 hover:bg-emerald-950/40 hover:text-emerald-400 hover:border-emerald-900/40 transition cursor-pointer" */}
      {/*                     > */}
      {/*                       <Tag className="h-2 w-2 inline ml-0.5" />{tag} */}
      {/*                     </button> */}
      {/*                   ))} */}
      {/*                   {item.tags.length > 3 && <span className="text-[9px] text-slate-600">+{item.tags.length - 3}</span>} */}
      {/*                 </div> */}
      {/*               )} */}
      {/*             </div> */}
      {/*           </div> */}
      {/*         ); */}
      {/*       })} */}
      {/*     </div> */}
      {/*   )} */}
      {/* )} */}
      {/* ================== انتهای بلوک غیرفعال‌سازی بازیکن‌محور ================== */}

      {/* RENDER VIEW: TEAM-CENTRIC */}
      {viewMode === "team" && (
        <div className="space-y-4">
          {/* Header Panel with Update Date and Color Legends */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-[#0a0a0c] border border-white/5 rounded-xl p-4 text-xs font-bold text-slate-300">
            <div className="flex items-center gap-2 text-emerald-400">
              <Calendar className="h-4 w-4 shrink-0" />
              <span>پیشخوان نقل و انتقالات — برگرفته از جابه‌جایی‌های ثبت‌شده باشگاه‌ها</span>
            </div>

            {/* Status Legend */}
            <div className="flex flex-wrap items-center gap-4 text-[11px]">
              <div className="flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded bg-emerald-500/10 border border-emerald-500/30 inline-block"></span>
                <span className="text-white">ورودی قطعی (سبز)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded bg-rose-950/20 border border-rose-500/30 inline-block"></span>
                <span className="text-white">خروجی قطعی (قرمز)</span>
              </div>
            </div>
          </div>

          {/* League + Season Filters */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {(["all", "pro-league", "league-1", "league-2"] as const).map((lg) => (
              <button
                key={lg}
                type="button"
                onClick={() => setLeagueFilter(lg)}
                aria-pressed={leagueFilter === lg}
                className={`px-3.5 py-1.5 rounded-xl font-bold transition cursor-pointer border ${
                  leagueFilter === lg
                    ? "bg-emerald-500 text-black border-emerald-500 shadow-lg shadow-emerald-500/10"
                    : "bg-[#0a0a0c] text-slate-400 border-white/5 hover:text-white hover:border-emerald-500/30"
                }`}
              >
                {lg === "all" ? "همه لیگ‌ها" : getLeagueLabel(lg)}
              </button>
            ))}

            <select
              value={boardSeasonValue}
              onChange={(e) => {
                setBoardSeasonFilter(e.target.value);
                setBoardHalfFilter("");
              }}
              className="mr-auto bg-[#0a0a0c] text-slate-300 border border-white/5 rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none focus:border-emerald-500/40"
              aria-label="فیلتر فصل"
            >
              <option value="all">همه فصل‌ها</option>
              {boardSeasonOptions.map((season: any) => (
                <option key={season.id} value={String(season.id)}>
                  فصل {formatStatNumber(String(season.name || season.id).replace(/^season-/, ""))}
                </option>
              ))}
            </select>

            <select
              value={boardHalfValue}
              onChange={(e) => setBoardHalfFilter(e.target.value)}
              className="bg-[#0a0a0c] text-slate-300 border border-white/5 rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none focus:border-emerald-500/40"
              aria-label="فیلتر نیم‌فصل"
            >
              <option value="first">نیم‌فصل اول</option>
              <option value="second">نیم‌فصل دوم</option>
            </select>
          </div>

          {(boardHalfCutoff || (boardHalfValue === "second" && boardResolvedSeasonId !== "all")) && (
            <p className="text-[10px] font-bold text-slate-500">
              {boardHalfCutoff
                ? `مرز نیم‌فصل اول: ${formatJalaliDate(boardHalfCutoff)}`
                : "مرز نیم‌فصل اول برای این فصل ثبت نشده است؛ نیم‌فصل دوم خالی است."}
            </p>
          )}

          {/* Table Headers (Visible on desktop screen sizes) */}
          <div className="hidden md:grid grid-cols-12 gap-4 px-4 py-2 bg-black/40 border-b border-white/5 text-[11px] font-black text-slate-400 text-right">
            <div className="col-span-2">تیم</div>
            <div className="col-span-5 flex items-center gap-1.5 bg-emerald-950/20 border border-emerald-500/10 px-2.5 py-1 rounded-lg text-emerald-400 w-fit">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
              خریدها و ورودی‌های قطعی
            </div>
            <div className="col-span-5 flex items-center gap-1.5 bg-rose-950/25 border border-rose-500/10 px-2.5 py-1 rounded-lg text-rose-400 w-fit">
              <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
              جدایی‌ها و خروجی‌های قطعی
            </div>
          </div>

          {boardLoading ? (
            <div className="space-y-2" aria-busy="true">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="h-[120px] rounded-2xl bg-white/[0.03] border border-white/5 animate-pulse" />
              ))}
            </div>
          ) : boardError ? (
            <EmptyState
              icon="search"
              title="خطا در دریافت اطلاعات"
              hint={boardError}
              actionLabel="تلاش دوباره"
              onAction={() => setBoardReloadTick((tick) => tick + 1)}
            />
          ) : filteredTeamTransfers.length > 0 ? (
            <div className="space-y-2">
              {filteredTeamTransfers.map((item: any) => (
                <div 
                  key={item.id} 
                  className="bg-[#0c0c0f] border border-white/5 rounded-2xl p-4 md:p-5 grid grid-cols-1 md:grid-cols-12 gap-4 hover:border-emerald-500/25 hover:shadow-[0_8px_28px_-10px_rgba(16,185,129,0.35)] hover:bg-[#0e0e12] transition-all duration-200 relative items-center text-right"
                >
                  {/* Column 1: Team identity Section */}
                  <div className="md:col-span-2 flex items-center gap-3 pt-1 md:pt-0 border-b border-white/5 pb-2 md:pb-0 md:border-b-0 md:border-l md:border-white/5 md:pl-2">
                    <TeamLogo logo={item.teamLogo} fallback="🛡️" size="lg" />
                    <div>
                      <h3 className="font-extrabold text-white text-sm leading-tight">{item.teamName}</h3>
                      <span className="text-[9px] inline-block mt-1 bg-emerald-950/40 border border-emerald-800/30 text-emerald-400 px-1.5 py-0.5 rounded font-bold">
                        {getLeagueLabel(item.league || "pro-league")}
                      </span>
                      <span className="block mt-1 font-mono text-[10px] font-black">
                        <span className="text-emerald-400">+{formatStatNumber((item.incomings || []).length)}</span>
                        <span className="text-slate-600"> / </span>
                        <span className="text-rose-400">-{formatStatNumber((item.outgoings || []).length)}</span>
                      </span>
                    </div>
                  </div>

                  {/* Column 2: Incomings (Green) */}
                  <div className="md:col-span-5 space-y-2 md:pl-3">
                    <div className="md:hidden text-[10px] font-bold text-emerald-400 mb-1">ورودی‌های قطعی (سبز):</div>
                    <TeamMovementPills items={item.incomings || []} tone="in" />
                  </div>

                  {/* Column 3: Outgoings (Red) */}
                  <div className="md:col-span-5 space-y-2 md:pl-3">
                    <div className="md:hidden text-[10px] font-bold text-rose-400 mb-1">خروجی‌های قطعی (قرمز):</div>
                    <TeamMovementPills items={item.outgoings || []} tone="out" />
                  </div>

                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              icon="search"
              title={boardTeams.length === 0 ? "در این نیم‌فصل جابه‌جایی ثبت نشده است" : "تیمی با این فیلتر پیدا نشد"}
              hint={
                boardTeams.length === 0
                  ? "با ثبت انتقال بازیکنان در دفتر جابه‌جایی‌ها، این پیشخوان به‌صورت خودکار پر می‌شود."
                  : "عبارت جستجو، فیلتر لیگ، فصل یا نیم‌فصل را تغییر دهید."
              }
              actionLabel="حذف فیلترها"
              onAction={() => {
                setSearchQuery("");
                setLeagueFilter("all");
                setBoardSeasonFilter("");
                setBoardHalfFilter("");
              }}
            />
          )}
        </div>
      )}

      {/* REAL, AUDITED CLUB MOVEMENTS — never mixed with Transfer News */}
      {viewMode === "movements" && (
        <ClubMovementsList
          searchQuery={searchQuery}
          onClearSearch={() => setSearchQuery("")}
        />
      )}
    </div>
  );
}

