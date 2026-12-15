// SEO faza2: server-side per-URL <head> meta for crawlers.
//
// The app is a pure CSR SPA: Express serves the same static index.html shell
// for every path, and the real title/canonical/og/JSON-LD only appears after
// JS + /api/detail fetches run in the browser. No-JS crawlers therefore see
// one duplicate page (canonical https://tabefotbal.ir) for the whole site —
// the root cause of the GSC "Duplicate / Alternate / Crawled-not-indexed"
// reports.
//
// This module injects the SAME meta the client Helmet blocks would render
// (SEO.tsx for tab surfaces, *DetailPage.tsx for detail surfaces) into the
// shell on the server, so each URL is self-canonical with a unique
// title/description. What users see never changes: React hydrates over it.
import fs from "fs";
import path from "path";
import { sanitizeRichText, toPlainText } from "../../shared/richText";
import { compareNewsNewestFirst } from "../../shared/newsSort";
import { getDataRevision } from "../state";

export const SITE_ORIGIN = "https://tabefotbal.ir";
export const SITE_NAME = "تب فوتبال";
const DEFAULT_IMAGE = `${SITE_ORIGIN}/og-default.png`;
const IMAGE_FALLBACK = "https://images.unsplash.com/photo-1508098682722-e99c43a406b2?auto=format&fit=crop&q=80&w=800";

export interface SeoMeta {
  title: string;
  description: string;
  canonical: string;
  ogType: string;
  ogImage?: string;
  robots?: string;
  jsonLd?: unknown;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Client counterpart: getSafeImageUrl (src/utils.ts) applies the same
// proxy/relative rules, but crawlers need absolute URLs, so relative paths
// are resolved against SITE_ORIGIN here instead of staying relative.
export function toAbsoluteUrl(url: unknown): string {
  const raw = String(url ?? "").trim();
  if (!raw) return IMAGE_FALLBACK;
  let out = raw;
  if (raw.includes("varzesh3.com") || raw.includes("varzesh") || raw.includes("livescore")) {
    out = `/api/image-proxy?url=${encodeURIComponent(raw)}`;
  }
  if (/^https?:\/\//i.test(out)) return out;
  if (out.startsWith("/")) return `${SITE_ORIGIN}${out}`;
  return out;
}

interface TabDef {
  title: string;
  description: string;
  url: string;
  robots?: string;
  jsonLd?: unknown;
}

// Single source of truth mirrors App.tsx <SEO .../> props exactly.
const TAB_DEFS: Record<string, TabDef> = {
  "/": {
    title: "پورتال جامع فوتبال ایران",
    description:
      "پورتال جامع فوتبال ایران - اخبار لحظه‌ای، نتایج زنده، جدول رده‌بندی لیگ برتر، آمار بازیکنان، نقل و انتقالات",
    url: "/",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "تب فوتبال",
      url: "https://tabefotbal.ir",
      description: "پورتال جامع فوتبال ایران",
      potentialAction: {
        "@type": "SearchAction",
        target: "https://tabefotbal.ir/news?q={search_term_string}",
        "query-input": "required name=search_term_string",
      },
    },
  },
  "/live-scores": {
    title: "نتایج زنده فوتبال",
    description: "پیگیری نتایج زنده مسابقات فوتبال ایران و لیگ‌های مختلف به صورت لحظه‌ای",
    url: "/live-scores",
  },
  "/pro-league": {
    title: "لیگ برتر خلیج فارس",
    description: "جدول رده‌بندی، نتایج و آمار لیگ برتر خلیج فارس فوتبال ایران",
    url: "/pro-league",
  },
  "/league-1": {
    title: "لیگ دسته اول آزادگان",
    description: "جدول رده‌بندی و نتایج لیگ دسته اول فوتبال ایران (آزادگان)",
    url: "/league-1",
  },
  "/league-2": {
    title: "لیگ دسته دوم کشوری",
    description: "جدول رده‌بندی و نتایج لیگ دسته دوم فوتبال ایران",
    url: "/league-2",
  },
  "/hazfi-cup": {
    title: "جام حذفی فوتبال ایران",
    description: "نتایج و جدول مسابقات جام حذفی فوتبال ایران",
    url: "/hazfi-cup",
  },
  "/news": {
    title: "آخرین اخبار فوتبال ایران",
    description: "آخرین اخبار فوتبال ایران، لیگ برتر، نقل و انتقالات و اخبار ورزشی",
    url: "/news",
  },
  "/transfers": {
    title: "نقل و انتقالات فوتبال ایران",
    description: "آخرین اخبار نقل و انتقالات فوتبال ایران، لیگ برتر و لیگ یک",
    url: "/transfers",
  },
  "/gallery": {
    title: "گالری تصاویر فوتبال",
    description: "گالری تصاویر بازیکنان، مسابقات و رویدادهای فوتبال ایران",
    url: "/gallery",
  },
  "/stats": {
    title: "آمار بازیکنان فوتبال ایران",
    description: "آمار پیشرفته بازیکنان فوتبال ایران، گلزنان، پاسورها و بهترین بازیکنان فصل",
    url: "/stats",
  },
  "/market": {
    title: "ترنسفر مارکت فوتبال ایران",
    description: "جستجوی پیشرفته بازیکنان فوتبال ایران با فیلتر پست، باشگاه، لیگ، سن و ارزش بازار",
    url: "/market",
  },
  "/admin": {
    title: "پنل مدیریت",
    description: "پنل مدیریت پورتال تب فوتبال",
    url: "/admin",
    robots: "noindex, nofollow",
  },
};

export function resolveTabMeta(pathname: string): SeoMeta | null {
  const def = TAB_DEFS[pathname];
  if (!def) return null;
  return {
    title: `${def.title} | ${SITE_NAME}`,
    description: def.description,
    canonical: `${SITE_ORIGIN}${def.url}`,
    ogType: "website",
    ogImage: DEFAULT_IMAGE,
    robots: def.robots || "index, follow",
    jsonLd: def.jsonLd,
  };
}

export type DetailKind = "news" | "team" | "player" | "match" | "coach" | "gallery";

const DETAIL_TABLES: Record<DetailKind, string> = {
  news: "news",
  team: "teams",
  player: "players",
  match: "matches",
  coach: "coaches",
  gallery: "images",
};

function coverOf(value: unknown): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  const obj = value as { url?: unknown };
  return typeof obj.url === "string" ? obj.url : "";
}

// Mirrors the *DetailPage.tsx Helmet blocks. Pure given db (unit-tested);
// returns null when the entity is missing so callers fall back to the shell.
export function resolveDetailMeta(kind: DetailKind, id: string, db: any): SeoMeta | null {
  const table = (db || {})[DETAIL_TABLES[kind]] || [];
  const item = table.find((row: any) => String(row?.id) === String(id));
  if (!item) return null;
  const canonical = `${SITE_ORIGIN}/${kind}/${id}`;
  switch (kind) {
    case "news": {
      const plainTitle = toPlainText(item.title) || "خبر";
      const description = toPlainText(item.summary) || plainTitle;
      return {
        title: `${plainTitle} | ${SITE_NAME}`,
        description,
        canonical,
        ogType: "article",
        ogImage: toAbsoluteUrl(item.image),
        jsonLd: {
          "@context": "https://schema.org",
          "@type": "NewsArticle",
          headline: plainTitle,
          description,
          articleBody: toPlainText(item.content).slice(0, 5000) || description,
          inLanguage: "fa-IR",
          image: toAbsoluteUrl(item.image),
          datePublished: item.createdAt,
          dateModified: item.updatedAt || item.createdAt,
          author: { "@type": "Organization", name: SITE_NAME, url: SITE_ORIGIN },
          publisher: {
            "@type": "Organization",
            name: SITE_NAME,
            logo: { "@type": "ImageObject", url: `${SITE_ORIGIN}/logo-512.png` },
          },
        },
      };
    }
    case "team":
      return {
        title: `${item.name} | ${SITE_NAME}`,
        description: `اطلاعات تیم ${item.name} - بازیکنان، نتایج و جدول رده‌بندی`,
        canonical,
        ogType: "sports_team",
        ogImage: toAbsoluteUrl(item.logo),
        jsonLd: {
          "@context": "https://schema.org",
          "@type": "SportsTeam",
          name: item.name,
          sport: "Soccer",
          logo: toAbsoluteUrl(item.logo),
        },
      };
    case "player":
      return {
        title: `${item.name} | ${SITE_NAME}`,
        description: `پروفایل ${item.name} - بازیکن ${item.teamName || ""} - آمار و عملکرد`,
        canonical,
        ogType: "profile",
        ogImage: toAbsoluteUrl(item.image),
        jsonLd: {
          "@context": "https://schema.org",
          "@type": "Person",
          name: item.name,
          jobTitle: "فوتبالیست",
          image: toAbsoluteUrl(item.image),
        },
      };
    case "match": {
      const title = `${item.teamHome || "—"} ${item.scoreHome ?? ""} - ${item.scoreAway ?? ""} ${item.teamAway || "—"}`;
      return {
        title: `${title} | ${SITE_NAME}`,
        description: `نتیجه مسابقه ${item.teamHome} مقابل ${item.teamAway} - ${item.date || ""}`,
        canonical,
        ogType: "sports_event",
        ogImage: DEFAULT_IMAGE,
        jsonLd: {
          "@context": "https://schema.org",
          "@type": "SportsEvent",
          name: `${item.teamHome} vs ${item.teamAway}`,
          startDate: item.date || undefined,
          eventStatus: item.status === "live" ? "https://schema.org/EventScheduled" : "https://schema.org/EventEnded",
        },
      };
    }
    case "coach":
      return {
        title: `${item.name} | ${SITE_NAME}`,
        description: `پروفایل مربی ${item.name}`,
        canonical,
        ogType: "profile",
        ogImage: toAbsoluteUrl(item.image),
        jsonLd: {
          "@context": "https://schema.org",
          "@type": "Person",
          name: item.name,
          jobTitle: "مربی فوتبال",
        },
      };
    case "gallery": {
      const photos = Array.isArray(item.photos) && item.photos.length > 0 ? item.photos : [];
      const cover = coverOf(photos[0]) || item.url || "";
      const title = item.title || item.caption || "گالری مصور فوتبال";
      const description = item.description || item.altText || title;
      return {
        title: `${title} | ${SITE_NAME}`,
        description,
        canonical,
        ogType: "article",
        ogImage: toAbsoluteUrl(cover),
        robots: "index, follow",
      };
    }
  }
}

export function resolveSeoMeta(pathname: string, db: any): SeoMeta {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const tab = resolveTabMeta(clean);
  if (tab) return tab;
  const match = clean.match(/^\/(news|team|player|match|coach|gallery)\/([^/]+)$/);
  if (match) {
    const detail = resolveDetailMeta(match[1] as DetailKind, decodeURIComponent(match[2]), db);
    if (detail) return detail;
  }
  // Unknown path or deleted entity: serve the generic shell (same as the
  // client, which renders its own loading/error state without Helmet).
  return resolveTabMeta("/") as SeoMeta;
}

function setMetaTag(shell: string, attr: "name" | "property", key: string, content: string): string {
  const tag = `<meta ${attr}="${key}" content="${escapeHtml(content)}" />`;
  const pattern = new RegExp(`<meta ${attr}="${key}" content="[^"]*" \\/>`);
  if (pattern.test(shell)) return shell.replace(pattern, () => tag);
  return shell.replace("</head>", () => `${tag}\n</head>`);
}

// Pure string surgery on the index.html shell. Every replacement uses a
// replacer function so `$` sequences in Persian titles can never leak into
// RegExp replacement patterns.
export function injectSeoMeta(shell: string, meta: SeoMeta): string {
  let html = shell;
  if (/<title>[\s\S]*?<\/title>/.test(html)) {
    html = html.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escapeHtml(meta.title)}</title>`);
  } else {
    html = html.replace("</head>", () => `<title>${escapeHtml(meta.title)}</title>\n</head>`);
  }
  html = setMetaTag(html, "name", "description", meta.description);
  html = setMetaTag(html, "name", "robots", meta.robots || "index, follow");
  const canonicalTag = `<link rel="canonical" href="${escapeHtml(meta.canonical)}" />`;
  if (/<link rel="canonical" href="[^"]*" \/>/.test(html)) {
    html = html.replace(/<link rel="canonical" href="[^"]*" \/>/, () => canonicalTag);
  } else {
    html = html.replace("</head>", () => `${canonicalTag}\n</head>`);
  }
  html = setMetaTag(html, "property", "og:type", meta.ogType);
  html = setMetaTag(html, "property", "og:title", meta.title);
  html = setMetaTag(html, "property", "og:description", meta.description);
  html = setMetaTag(html, "property", "og:image", meta.ogImage || DEFAULT_IMAGE);
  html = setMetaTag(html, "property", "og:url", meta.canonical);
  html = setMetaTag(html, "name", "twitter:title", meta.title);
  html = setMetaTag(html, "name", "twitter:description", meta.description);
  html = setMetaTag(html, "name", "twitter:image", meta.ogImage || DEFAULT_IMAGE);
  if (meta.jsonLd !== undefined) {
    const script = `<script type="application/ld+json">${JSON.stringify(meta.jsonLd).replace(/<\//g, "<\\/")}</script>`;
    html = html.replace("</head>", () => `${script}\n</head>`);
  }
  return html;
}

// ---- Crawler / AI-readable body content ----
// The app is a CSR SPA, so without JavaScript the <body> is an empty <div id="root">.
// These pure helpers render a semantic HTML summary of the page from the
// in-memory DB and inject it into #root. React's createRoot() replaces the
// container on mount, so browser users still get the full SPA while crawlers,
// AI tools and no-JS clients get real Persian text, headlines, article bodies
// and standings.

const HOME_NEWS_LIMIT = 20;
const LIST_NEWS_LIMIT = 30;

function linkTag(href: string, text: string): string {
  return `<a href="${escapeHtml(SITE_ORIGIN + href)}">${escapeHtml(text)}</a>`;
}

function newsListHtml(news: any[], limit: number): string {
  const items = [...(Array.isArray(news) ? news : [])].sort(compareNewsNewestFirst).slice(0, limit);
  if (items.length === 0) return "";
  const lis = items.map((item) => {
    const id = String(item?.id || "");
    const title = toPlainText(item?.title) || "خبر";
    const summary = toPlainText(item?.summary);
    return `<li>${linkTag(`/news/${encodeURIComponent(id)}`, title)}${summary ? ` — ${escapeHtml(summary)}` : ""}</li>`;
  });
  return `<ul>${lis.join("")}</ul>`;
}

const STANDINGS_LABELS: Record<string, string> = {
  "pro-league": "لیگ برتر خلیج فارس",
  "league-1": "لیگ دسته اول (آزادگان)",
  "league-2-group-a": "لیگ دسته دوم (گروه الف)",
  "league-2-group-b": "لیگ دسته دوم (گروه ب)",
  futsal: "فوتسال",
};

function standingsHtml(standings: any, only?: string[]): string {
  if (!standings || typeof standings !== "object") return "";
  const blocks: string[] = [];
  for (const [key, label] of Object.entries(STANDINGS_LABELS)) {
    if (only && !only.includes(key)) continue;
    const rows = Array.isArray(standings[key]) ? standings[key].slice(0, 20) : [];
    if (rows.length === 0) continue;
    const trs = rows
      .map((row: any) => {
        const cells = [row?.rank, row?.team, row?.played, row?.goalDifference, row?.points]
          .map((v) => `<td>${escapeHtml(v ?? "")}</td>`)
          .join("");
        return `<tr>${cells}</tr>`;
      })
      .join("");
    blocks.push(
      `<h3>${escapeHtml(label)}</h3><table><thead><tr><th>رتبه</th><th>تیم</th><th>بازی</th><th>تفاضل</th><th>امتیاز</th></tr></thead><tbody>${trs}</tbody></table>`
    );
  }
  return blocks.length > 0 ? `<section><h2>جدول رده‌بندی</h2>${blocks.join("")}</section>` : "";
}

function transfersHtml(transfers: any[]): string {
  const items = (Array.isArray(transfers) ? transfers : []).slice(-LIST_NEWS_LIMIT).reverse();
  if (items.length === 0) return "";
  const lis = items.map((t: any) => {
    const player = t?.playerName || t?.name || "انتقال";
    const from = t?.fromTeam || "";
    const to = t?.toTeam || "";
    const desc = toPlainText(t?.description || t?.details || "");
    return `<li>${escapeHtml(player)}${from || to ? ` — از ${escapeHtml(from)} به ${escapeHtml(to)}` : ""}${desc ? `: ${escapeHtml(desc)}` : ""}</li>`;
  });
  return `<ul>${lis.join("")}</ul>`;
}

function galleryListHtml(images: any[]): string {
  const items = (Array.isArray(images) ? images : []).slice(0, LIST_NEWS_LIMIT);
  if (items.length === 0) return "";
  const lis = items.map((img: any) => {
    const title = img?.title || img?.caption || "گالری تصاویر";
    const desc = toPlainText(img?.description || img?.altText || "");
    return `<li>${linkTag(`/gallery/${encodeURIComponent(String(img?.id || ""))}`, title)}${desc ? ` — ${escapeHtml(desc)}` : ""}</li>`;
  });
  return `<ul>${lis.join("")}</ul>`;
}

function matchesHtml(matches: any[]): string {
  const items = (Array.isArray(matches) ? matches : []).slice(0, LIST_NEWS_LIMIT);
  if (items.length === 0) return "";
  const lis = items.map((m: any) => {
    const home = m?.teamHome || "—";
    const away = m?.teamAway || "—";
    const score = m?.scoreHome != null || m?.scoreAway != null ? ` ${m?.scoreHome ?? ""} - ${m?.scoreAway ?? ""} ` : " vs ";
    const date = m?.date ? ` (${String(m.date)})` : "";
    return `<li>${escapeHtml(home)}${escapeHtml(score)}${escapeHtml(away)}${escapeHtml(date)}</li>`;
  });
  return `<ul>${lis.join("")}</ul>`;
}

function teamsHtml(teams: any[]): string {
  const items = (Array.isArray(teams) ? teams : []).slice(0, 100);
  if (items.length === 0) return "";
  const lis = items
    .filter((t: any) => t?.id && t?.name)
    .map((t: any) => `<li>${linkTag(`/team/${encodeURIComponent(String(t.id))}`, String(t.name))}</li>`);
  return lis.length > 0 ? `<ul>${lis.join("")}</ul>` : "";
}

function detailContentHtml(pathname: string, db: any): string {
  const match = pathname.match(/^\/(news|team|player|match|coach|gallery)\/([^/]+)$/);
  if (!match) return "";
  const kind = match[1] as DetailKind;
  const id = decodeURIComponent(match[2]);
  const table = (db || {})[DETAIL_TABLES[kind]] || [];
  const item = table.find((row: any) => String(row?.id) === String(id));
  if (!item) return "";

  switch (kind) {
    case "news": {
      const title = toPlainText(item.title) || "خبر";
      const summary = toPlainText(item.summary);
      const body = sanitizeRichText(item.content);
      const meta: string[] = [];
      if (item.createdAt) meta.push(`<p>تاریخ انتشار: ${escapeHtml(String(item.createdAt))}</p>`);
      if (item.category) meta.push(`<p>دسته: ${escapeHtml(String(item.category))}</p>`);
      return (
        `<article><h1>${escapeHtml(title)}</h1>${meta.join("")}` +
        `${summary ? `<p>${escapeHtml(summary)}</p>` : ""}` +
        `${body ? `<div>${body}</div>` : ""}</article>`
      );
    }
    case "team": {
      const name = String(item.name || "");
      const players = ((db || {}).players || []).filter(
        (p: any) => String(p?.teamId ?? "") === String(item.id) || (name && p?.teamName === name)
      );
      const coaches = ((db || {}).coaches || []).filter(
        (c: any) => String(c?.teamId ?? "") === String(item.id) || (name && c?.teamName === name)
      );
      const playerLis = players
        .slice(0, 60)
        .map((p: any) => `<li>${escapeHtml(p?.name || "")}${p?.position ? ` — ${escapeHtml(String(p.position))}` : ""}</li>`)
        .join("");
      const coachLis = coaches.map((c: any) => `<li>${escapeHtml(c?.name || "")}</li>`).join("");
      return (
        `<article><h1>${escapeHtml(name)}</h1>` +
        `${coachLis ? `<h2>مربی</h2><ul>${coachLis}</ul>` : ""}` +
        `${playerLis ? `<h2>بازیکنان</h2><ul>${playerLis}</ul>` : ""}</article>`
      );
    }
    case "player": {
      const facts: Array<[string, unknown]> = [
        ["تیم", item.teamName],
        ["پست", item.position],
        ["ملیت", item.nationality],
        ["تاریخ تولد", item.birthDate],
        ["قد", item.height],
      ];
      const rows = facts
        .filter(([, v]) => v !== undefined && v !== null && v !== "")
        .map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`)
        .join("");
      return `<article><h1>${escapeHtml(String(item.name || ""))}</h1>${rows ? `<dl>${rows}</dl>` : ""}</article>`;
    }
    case "match": {
      const title = `${item.teamHome || "—"} ${item.scoreHome ?? ""} - ${item.scoreAway ?? ""} ${item.teamAway || "—"}`;
      const meta = item.date ? `<p>تاریخ: ${escapeHtml(String(item.date))}</p>` : "";
      const events = Array.isArray(item.events)
        ? item.events
            .map((ev: any) => {
              const minute = ev?.minute != null ? `${ev.minute}'` : "";
              const player = ev?.playerName || ev?.player || "";
              const type = ev?.type || ev?.eventType || "";
              return `<li>${escapeHtml(minute)} ${escapeHtml(player)}${type ? ` (${escapeHtml(String(type))})` : ""}</li>`;
            })
            .join("")
        : "";
      return `<article><h1>${escapeHtml(title)}</h1>${meta}${events ? `<ul>${events}</ul>` : ""}</article>`;
    }
    case "coach": {
      const team = item.teamName ? `<p>تیم: ${escapeHtml(String(item.teamName))}</p>` : "";
      return `<article><h1>${escapeHtml(String(item.name || ""))}</h1>${team}</article>`;
    }
    case "gallery": {
      const title = String(item.title || item.caption || "گالری مصور فوتبال");
      const description = toPlainText(item.description || item.altText || "");
      const photos = Array.isArray(item.photos) ? item.photos : [];
      const photoLis = photos
        .map((p: any) => {
          const url = typeof p === "string" ? p : p?.url || "";
          const caption = typeof p === "object" && p ? toPlainText(p.caption || p.altText || "") : "";
          return url ? `<li><a href="${escapeHtml(toAbsoluteUrl(url))}">${escapeHtml(caption || url)}</a></li>` : "";
        })
        .join("");
      return (
        `<article><h1>${escapeHtml(title)}</h1>` +
        `${description ? `<p>${escapeHtml(description)}</p>` : ""}` +
        `${photoLis ? `<ul>${photoLis}</ul>` : ""}</article>`
      );
    }
  }
}

export function renderContentHtml(pathname: string, db: any): string {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const detail = detailContentHtml(clean, db);
  if (detail) return detail;

  const src = db || {};
  const news = src.news || [];
  const tabDesc = (path: string) => {
    const def = TAB_DEFS[path];
    return def ? `<p>${escapeHtml(def.description)}</p>` : "";
  };
  switch (clean) {
    case "/":
      return (
        `<h1>تب فوتبال — پورتال جامع فوتبال ایران</h1>${tabDesc("/")}` +
        `<section><h2>آخرین اخبار فوتبال ایران</h2>${newsListHtml(news, HOME_NEWS_LIMIT)}</section>` +
        standingsHtml(src.standings)
      );
    case "/news":
      return `<h1>آخرین اخبار فوتبال ایران</h1>${tabDesc("/news")}${newsListHtml(news, LIST_NEWS_LIMIT)}`;
    case "/transfers":
      return `<h1>نقل و انتقالات فوتبال ایران</h1>${tabDesc("/transfers")}${transfersHtml(src.transfers)}`;
    case "/gallery":
      return `<h1>گالری تصاویر فوتبال</h1>${tabDesc("/gallery")}${galleryListHtml(src.images)}`;
    case "/live-scores":
      return `<h1>نتایج زنده فوتبال</h1>${tabDesc("/live-scores")}${matchesHtml(src.matches)}`;
    case "/pro-league":
      return `<h1>لیگ برتر خلیج فارس</h1>${tabDesc("/pro-league")}${standingsHtml(src.standings, ["pro-league"])}`;
    case "/league-1":
      return `<h1>لیگ دسته اول آزادگان</h1>${tabDesc("/league-1")}${standingsHtml(src.standings, ["league-1"])}`;
    case "/league-2":
      return `<h1>لیگ دسته دوم کشوری</h1>${tabDesc("/league-2")}${standingsHtml(src.standings, ["league-2-group-a", "league-2-group-b"])}`;
    case "/hazfi-cup":
      return `<h1>جام حذفی فوتبال ایران</h1>${tabDesc("/hazfi-cup")}${newsListHtml(news.filter((n: any) => n?.category === "hazfi-cup"), HOME_NEWS_LIMIT)}`;
    case "/stats":
      return `<h1>آمار بازیکنان فوتبال ایران</h1>${tabDesc("/stats")}${standingsHtml(src.standings)}`;
    case "/market":
      return `<h1>ترنسفر مارکت فوتبال ایران</h1>${tabDesc("/market")}<h2>تیم‌ها</h2>${teamsHtml(src.teams)}`;
    default:
      return "";
  }
}

// Injects pre-rendered body content into the SPA mount point. React's
// createRoot() wipes #root on mount. The fallback is hidden inline so JS users
// never see a flash of unstyled text while the bundle loads; a <noscript>
// style unhides it when JS is disabled. Crawlers/AI tools still see the full
// text in the initial HTML. Shells without the mount point are returned as-is.
export function injectSeoContent(shell: string, content: string): string {
  if (!content) return shell;
  const marker = '<div id="root"></div>';
  if (!shell.includes(marker)) return shell;
  const wrapped =
    `<div id="root"><main data-ssr="1" dir="rtl" style="display:none">${content}</main></div>` +
    `<noscript><style>[data-ssr]{display:block !important}</style></noscript>`;
  return shell.replace(marker, () => wrapped);
}

// ---- tiny runtime (impure part kept minimal; everything above is pure) ----

let shellCache: string | null = null;

export function getSeoShell(distPath: string): string {
  if (shellCache !== null) return shellCache;
  shellCache = fs.readFileSync(path.join(distPath, "index.html"), "utf8");
  return shellCache;
}

const pageCache = new Map<string, { html: string; expires: number; revision: number }>();
const PAGE_CACHE_TTL_MS = 5 * 60 * 1000;
const PAGE_CACHE_MAX = 1000;

export function renderSeoPage(pathname: string, distPath: string, db: any): string {
  const meta = resolveSeoMeta(pathname, db);
  const cleanPath = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const now = Date.now();
  const revision = getDataRevision();
  const hit = pageCache.get(cleanPath);
  if (hit && hit.expires > now && hit.revision === revision) return hit.html;
  const content = renderContentHtml(pathname, db);
  const html = injectSeoContent(injectSeoMeta(getSeoShell(distPath), meta), content);
  if (pageCache.size >= PAGE_CACHE_MAX) pageCache.clear();
  pageCache.set(cleanPath, { html, expires: now + PAGE_CACHE_TTL_MS, revision });
  return html;
}

export function clearSeoCache(): void {
  shellCache = null;
  pageCache.clear();
}
