import { Express, Request, Response } from "express";

// /llms.txt — plain-text site guide for AI assistants and LLM crawlers
// (llmstxt.org convention). Static on purpose: cheap, cacheable, no DB read.
const LLMS_TXT = `# تب فوتبال (Tabe Football)

> پورتال جامع فوتبال ایران: اخبار لحظه‌ای، نتایج زنده، جدول رده‌بندی لیگ‌های ایران، آمار بازیکنان، نقل و انتقالات، لژیونرها و گالری تصاویر.
> Tabe Football is a Persian-language Iranian football portal covering news, live scores, standings, player stats, transfers, legionnaires and photo galleries.

- زبان / Language: فارسی (fa-IR), راست‌به‌چپ (RTL)
- وب‌سایت / Website: https://tabefotbal.ir
- نقشه سایت / Sitemap: https://tabefotbal.ir/sitemap.xml
- فید خبرها / News: https://tabefotbal.ir/news

## بخش‌های اصلی / Main sections

- [اخبار فوتبال ایران](https://tabefotbal.ir/news): آخرین اخبار فوتبال ایران، لیگ برتر، نقل و انتقالات و گزارش‌ها
- [نتایج زنده](https://tabefotbal.ir/live-scores): نتایج زنده مسابقات فوتبال ایران
- [لیگ برتر خلیج فارس](https://tabefotbal.ir/pro-league): جدول رده‌بندی، نتایج و آمار لیگ برتر
- [لیگ دسته اول آزادگان](https://tabefotbal.ir/league-1): جدول رده‌بندی و نتایج لیگ یک
- [لیگ دسته دوم](https://tabefotbal.ir/league-2): جدول رده‌بندی و نتایج لیگ دو
- [جام حذفی](https://tabefotbal.ir/hazfi-cup): نتایج و جدول جام حذفی فوتبال ایران
- [نقل و انتقالات](https://tabefotbal.ir/transfers): اخبار نقل و انتقالات فوتبال ایران
- [گالری تصاویر](https://tabefotbal.ir/gallery): گالری تصاویر بازیکنان، مسابقات و رویدادها
- [آمار بازیکنان](https://tabefotbal.ir/stats): گلزنان، پاسورها و بهترین بازیکنان فصل
- [ترنسفر مارکت](https://tabefotbal.ir/market): جستجوی بازیکنان با فیلتر باشگاه، لیگ، پست، سن و ارزش بازار

## الگوهای صفحات / URL patterns

- خبر: https://tabefotbal.ir/news/{id}
- تیم: https://tabefotbal.ir/team/{id}
- بازیکن: https://tabefotbal.ir/player/{id}
- مسابقه: https://tabefotbal.ir/match/{id}
- مربی: https://tabefotbal.ir/coach/{id}
- گالری: https://tabefotbal.ir/gallery/{id}

## یادداشت برای ابزارهای هوش مصنوعی / Notes for AI tools

- همه صفحات عمومی، محتوای خوانا (تیتر، خلاصه، متن کامل خبر، جدول رده‌بندی و مشخصات تیم/بازیکن/مسابقه) را در HTML اولیه دارند و بدون اجرای جاوااسکریپت هم قابل خواندن هستند.
- داده‌های ساختاریافته (JSON-LD از نوع WebSite، NewsArticle، SportsTeam، Person و SportsEvent) در <head> هر صفحه قرار دارد.
- محتوای عمومی سایت برای خواندن و استناد توسط دستیارهای هوش مصنوعی آزاد است؛ لطفاً منبع را با لینک به tabefotbal.ir ذکر کنید.
- مسیرهای /admin و /api/ برای عموم بسته هستند؛ برای محتوای صفحات از نشانی‌های بالا استفاده کنید.
`;

export function registerLlmsRoutes(app: Express) {
  app.get("/llms.txt", (_req: Request, res: Response) => {
    res.type("text/plain; charset=utf-8");
    res.set("Cache-Control", "public, max-age=3600");
    return res.send(LLMS_TXT);
  });
}
