import express, { Express, Request, Response } from "express";
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { createHash } from "crypto";
import { pipeline } from "stream/promises";
import { spawn } from "child_process";
import { pool } from "../db";
import { logMessage } from "../utils/logger";
import { auditLog } from "../utils/audit";
import { requirePermission } from "../middleware/auth";
import { saveDB, markTablesDirty, pendingSaveWaiters } from "../services/database";
import { flushViewCountsNow } from "../services/viewTracker";
import {
  getSystemMetrics,
  getPostgresMetrics,
  getMediaStats,
  getVisitorStats,
  getAuditStats,
  getHttpStats,
  getPerfMetrics,
  getRunningVersion,
  getCacheHealth
} from "../services/monitoring";

// ============================================
// مسیرهای سامانه نظارت، بازدید و عملیات
// ============================================

const BACKUPS_DIR = path.join(process.cwd(), "backups");
const UPLOADS_DIR = path.join(process.cwd(), "uploads");
const DB_BACKUP_RE = /^backup_.*\.sql(\.gz)?$/;
const UPLOADS_BACKUP_RE = /^uploads_.*\.tar$/;
const BOT_RE = /bot|crawl|spider|slurp|curl|wget|python|node|headless|axios|php|java|postman|monitoring/i;

function getClientIp(req: Request): string {
  return (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.ip || "";
}

function ensureBackupsDir(): void {
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
}

/**
 * Pre-flight for one-click backups (VPS failures were opaque).
 * Returns a precise, user-facing reason instead of a generic error:
 * missing/unwritable directory, or a (nearly) full disk.
 */
function preflightBackupDir(): { ok: boolean; error?: string } {
  try {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  } catch (err: any) {
    return { ok: false, error: `ساخت پوشه بکاپ ناممکن است (${BACKUPS_DIR}): ${err?.message || err}. راه‌حل روی سرور: ساخته شدن پوشه backups کنار docker-compose و دسترسی نوشتن آن را بررسی کنید.` };
  }
  try {
    const probe = path.join(BACKUPS_DIR, `.write-test-${Date.now()}.tmp`);
    fs.writeFileSync(probe, "ok");
    fs.unlinkSync(probe);
  } catch (err: any) {
    return { ok: false, error: `دسترسی نوشتن به پوشه بکاپ نیست (${BACKUPS_DIR}): ${err?.message || err}. راه‌حل روی سرور: chown -R 100:101 backups (کاربر appuser داخل کانتینر) — این شایع‌ترین علت روی VPS است.` };
  }
  try {
    const st = (fs as any).statfsSync ? (fs as any).statfsSync(BACKUPS_DIR) : null;
    if (st && typeof st.bavail === "number" && typeof st.bsize === "number") {
      const freeBytes = Number(st.bavail) * Number(st.bsize);
      if (freeBytes < 100 * 1024 * 1024) {
        return { ok: false, error: `فضای دیسک برای بکاپ کافی نیست (مانده: ${Math.round(freeBytes / 1024 / 1024)}MB).` };
      }
    }
  } catch {
    // statfs unavailable on this platform — skip the space check
  }
  return { ok: true };
}

function listBackups(): { file: string; size: number; createdAt: string; kind: "db" | "uploads"; hasChecksum: boolean }[] {
  ensureBackupsDir();
  try {
    const files = fs
      .readdirSync(BACKUPS_DIR)
      .filter((f: string) => DB_BACKUP_RE.test(f) || UPLOADS_BACKUP_RE.test(f))
      .map((f: string) => {
        const st = fs.statSync(path.join(BACKUPS_DIR, f));
        return {
          file: f,
          size: st.size,
          createdAt: st.mtime.toISOString(),
          kind: (UPLOADS_BACKUP_RE.test(f) ? "uploads" : "db") as "db" | "uploads",
          hasChecksum: fs.existsSync(path.join(BACKUPS_DIR, `${f}.sha256`))
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return files;
  } catch {
    return [];
  }
}

// ---------- پشتیبان‌گیری با pg_dump ----------
function runPgDump(outputFile: string): Promise<{ ok: boolean; error?: string }> {
  return new Promise(resolve => {
    const args = [
      "-h", process.env.DB_HOST || "localhost",
      "-p", process.env.DB_PORT || "5432",
      "-U", process.env.DB_USER || "tabe_admin",
      "-d", process.env.DB_NAME || "tabe_football",
      "--no-owner", "--no-privileges"
    ];
    const proc = spawn("pg_dump", args, {
      env: { ...process.env, PGPASSWORD: process.env.DB_PASSWORD || "" }
    });
    const out = fs.createWriteStream(outputFile);
    let errOutput = "";
    let settled = false;
    const settle = (ok: boolean, error?: string) => {
      if (settled) return;
      settled = true;
      resolve({ ok, error });
    };
    out.on("error", (err: NodeJS.ErrnoException) => {
      proc.kill("SIGTERM");
      settle(false, `خطا در نوشتن فایل بکاپ: ${err.message}`);
    });
    proc.stdout.pipe(out);
    proc.stderr.on("data", (d: Buffer) => {
      errOutput += String(d);
    });
    proc.on("error", (err: any) => settle(false, `pg_dump اجرا نشد (باینری در دسترس نیست؟): ${err.message}`));
    proc.on("close", code => {
      out.close();
      if (code === 0) {
        settle(true);
      } else {
        fs.unlink(outputFile, () => {});
        const tail = errOutput.slice(-600);
        settle(false, `pg_dump با کد ${code} خارج شد. ${tail}`);
      }
    });
  });
}

// ---------- پشتیبان‌گیری جایگزین (بدون pg_dump) ----------
async function fallbackSqlDump(outputFile: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const tablesRes = await pool.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`
    );
    const tables: string[] = tablesRes.rows.map((r: any) => r.table_name).filter((t: string) => t !== "spatial_ref_sys");
    const lines: string[] = [];
    lines.push("-- Tabe Football Fallback SQL Dump");
    lines.push("SET client_encoding = 'UTF8';");
    lines.push("SET standard_conforming_strings = on;");
    lines.push("BEGIN;");
    lines.push("");

    const sqlLiteral = (val: any): string => {
      if (val === null || val === undefined) return "NULL";
      if (typeof val === "number") return String(val);
      if (typeof val === "boolean") return val ? "true" : "false";
      if (typeof val === "object") return "'" + JSON.stringify(val).replace(/'/g, "''") + "'";
      return "'" + String(val).replace(/'/g, "''") + "'";
    };

    for (const table of tables) {
      const q = `SELECT * FROM public."${table}"`;
      try {
        const res = await pool.query(q);
        if (res.rows.length === 0) continue;
        const cols = Object.keys(res.rows[0]);
        const colStr = cols.map((c: string) => `"${c}"`).join(", ");
        for (const row of res.rows) {
          const vals = cols.map(c => sqlLiteral(row[c])).join(", ");
          lines.push(`INSERT INTO public."${table}" (${colStr}) VALUES (${vals});`);
        }
        lines.push("");
      } catch {
        // جدول قابل خواندن نیست؛ رد شو
      }
    }

    lines.push("COMMIT;");
    fs.writeFileSync(outputFile, lines.join("\n"), "utf8");
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message || String(e) };
  }
}

/**
 * Streaming, not gzipSync: a 60MB dump through zlib.gzipSync(level 9) blocks
 * the event loop for seconds and the whole site stops answering. Level 6 is
 * the same ratio for a dump of mostly repeated SQL text.
 */
async function gzipFile(file: string): Promise<string> {
  const gz = `${file}.gz`;
  try {
    await pipeline(
      fs.createReadStream(file),
      zlib.createGzip({ level: 6 }),
      fs.createWriteStream(gz)
    );
    fs.unlinkSync(file);
    return gz;
  } catch {
    try {
      fs.unlinkSync(gz);
    } catch {
      // ignore
    }
    return file;
  }
}

/** Writes <file>.sha256 in `sha256sum -c` format so the PC can verify it. */
async function sha256File(file: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const hash = createHash("sha256");
    const rs = fs.createReadStream(file);
    rs.on("data", (chunk: string | Buffer) => hash.update(chunk));
    rs.on("error", reject);
    rs.on("end", () => {
      try {
        fs.writeFileSync(`${file}.sha256`, `${hash.digest("hex")}  ${path.basename(file)}\n`, "utf8");
        resolve();
      } catch (err) {
        reject(err);
      }
    });
  });
}

function pruneBackups(keep = 30): void {
  try {
    const files = listBackups().filter(b => b.kind === "db");
    files.slice(keep).forEach(f => {
      fs.unlinkSync(path.join(BACKUPS_DIR, f.file));
      try {
        fs.unlinkSync(path.join(BACKUPS_DIR, `${f.file}.sha256`));
      } catch {
        // sidecar may not exist for archives made before checksums existed
      }
    });
  } catch {
    // ignore
  }
}

function pruneUploads(keep = 2): void {
  try {
    const files = listBackups().filter(b => b.kind === "uploads");
    files.slice(keep).forEach(f => {
      fs.unlinkSync(path.join(BACKUPS_DIR, f.file));
      try {
        fs.unlinkSync(path.join(BACKUPS_DIR, `${f.file}.sha256`));
      } catch {
        // ignore
      }
    });
  } catch {
    // ignore
  }
}

function dirBytes(dir: string): number {
  let total = 0;
  const walk = (d: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else {
        try {
          total += fs.statSync(p).size;
        } catch {
          // file vanished mid-walk
        }
      }
    }
  };
  walk(dir);
  return total;
}

/**
 * Uploads are ~770MB on the live VPS, so the space check has to be about the
 * archive itself, not the generic 100MB probe used for pg_dump. A tar that
 * runs out of disk halfway is worse than none: it looks like a backup.
 */
function preflightUploads(): { ok: boolean; error?: string; bytes?: number } {
  if (!fs.existsSync(UPLOADS_DIR)) {
    return { ok: false, error: `پوشه تصاویر پیدا نشد (${UPLOADS_DIR}).` };
  }
  const bytes = dirBytes(UPLOADS_DIR);
  try {
    const st = (fs as any).statfsSync ? (fs as any).statfsSync(BACKUPS_DIR) : null;
    if (st && typeof st.bavail === "number" && typeof st.bsize === "number") {
      const free = Number(st.bavail) * Number(st.bsize);
      const need = Math.ceil(bytes * 1.1) + 64 * 1024 * 1024;
      if (free < need) {
        return {
          ok: false,
          error: `فضای دیسک برای آرشیو تصاویر کافی نیست (لازم: ${Math.round(need / 1048576)}MB، مانده: ${Math.round(free / 1048576)}MB).`
        };
      }
    }
  } catch {
    // statfs unavailable — continue, tar will fail loudly if the disk is full
  }
  return { ok: true, bytes };
}

function tarUploads(outputFile: string): Promise<{ ok: boolean; error?: string }> {
  return new Promise(resolve => {
    // Same layout the CLI script produces: archive root is "uploads/".
    const proc = spawn("tar", ["-cf", outputFile, "-C", path.dirname(UPLOADS_DIR), path.basename(UPLOADS_DIR)]);
    let errOutput = "";
    let settled = false;
    const settle = (ok: boolean, error?: string) => {
      if (settled) return;
      settled = true;
      resolve({ ok, error });
    };
    proc.stderr.on("data", (d: Buffer) => {
      errOutput += String(d);
    });
    proc.on("error", (err: any) => settle(false, `tar اجرا نشد (باینری در دسترس نیست؟): ${err.message}`));
    proc.on("close", code => {
      if (code === 0) {
        settle(true);
      } else {
        fs.unlink(outputFile, () => {});
        settle(false, `tar با کد ${code} خارج شد. ${errOutput.slice(-400)}`);
      }
    });
  });
}

/** Shared by the synchronous endpoint and the async "all" job. */
async function createDbBackup(): Promise<
  { ok: true; file: string; size: number } | { ok: false; stage: string; error: string }
> {
  const pre = preflightBackupDir();
  if (!pre.ok) return { ok: false, stage: "filesystem", error: pre.error || "unknown" };
  const ts = new Date().toISOString().replace(/[-:T.]/g, "").slice(0, 14);
  const rawFile = path.join(BACKUPS_DIR, `backup_${ts}.sql`);

  let result = await runPgDump(rawFile);
  let stage = "pg_dump";
  if (!result.ok) {
    // اگر pg_dump در دسترس نبود، از دامپ جایگزین استفاده کن
    logMessage("warn", "api", `pg_dump در دسترس نیست؛ استفاده از دامپ جایگزین. (${result.error})`);
    result = await fallbackSqlDump(rawFile);
    stage = "fallback";
  }
  if (!result.ok) return { ok: false, stage, error: result.error || "unknown" };

  const finalFile = await gzipFile(rawFile);
  await sha256File(finalFile);
  pruneBackups();
  return { ok: true, file: path.basename(finalFile), size: fs.statSync(finalFile).size };
}

/**
 * A tar of the whole uploads tree takes minutes on a one-core VPS, far past
 * nginx's 60s proxy_read_timeout. So the HTTP call only starts the work and
 * the panel polls /api/diagnostics/backup/job for the result.
 */
type BackupJobState = {
  state: "idle" | "running" | "done" | "error";
  kind?: "uploads" | "all";
  step?: string;
  startedAt?: string;
  finishedAt?: string;
  file?: string;
  size?: number;
  error?: string;
};
let backupJob: BackupJobState = { state: "idle" };

async function runUploadsBackup(kind: "uploads" | "all"): Promise<void> {
  try {
    if (kind === "all") {
      backupJob.step = "db";
      const db = await createDbBackup();
      if (!db.ok) {
        backupJob = {
          ...backupJob,
          state: "error",
          step: "db",
          finishedAt: new Date().toISOString(),
          error: `خطا در بکاپ دیتابیس [${db.stage}]: ${db.error}`
        };
        return;
      }
    }

    backupJob.step = "uploads";
    const pre = preflightUploads();
    if (!pre.ok) {
      backupJob = { ...backupJob, state: "error", step: "uploads", finishedAt: new Date().toISOString(), error: pre.error || "unknown" };
      return;
    }

    const ts = new Date().toISOString().replace(/[-:T.]/g, "").slice(0, 14);
    const out = path.join(BACKUPS_DIR, `uploads_${ts}.tar`);
    const tmp = `${out}.partial`;
    const r = await tarUploads(tmp);
    if (!r.ok) {
      backupJob = { ...backupJob, state: "error", step: "uploads", finishedAt: new Date().toISOString(), error: r.error || "unknown" };
      return;
    }
    fs.renameSync(tmp, out);
    backupJob.step = "checksum";
    await sha256File(out);
    pruneUploads();
    backupJob = {
      ...backupJob,
      state: "done",
      step: "done",
      finishedAt: new Date().toISOString(),
      file: path.basename(out),
      size: fs.statSync(out).size
    };
    logMessage("info", "api", `بکاپ تصاویر با موفقیت انجام شد: ${path.basename(out)} (${Math.round(fs.statSync(out).size / 1048576)}MB)`);
  } catch (err: any) {
    backupJob = {
      ...backupJob,
      state: "error",
      finishedAt: new Date().toISOString(),
      error: err?.message || String(err)
    };
    logMessage("error", "api", "خطا در بکاپ تصاویر", err?.message || err);
  }
}

function startBackupJob(kind: "uploads" | "all"): boolean {
  if (backupJob.state === "running") return false;
  backupJob = { state: "running", kind, step: kind === "all" ? "db" : "uploads", startedAt: new Date().toISOString() };
  void runUploadsBackup(kind);
  return true;
}

export function registerDiagnosticsRoutes(app: Express) {
  // ---------- دریافت همه اطلاعات مانیتورینگ به صورت یکجا ----------
  app.get("/api/diagnostics", requirePermission("diagnostics"), async (req: Request, res: Response) => {
    try {
      if (req.query.refresh === "true") {
        markTablesDirty("all");
        await saveDB();
      }
      const [postgres, visitors, audit, media, system, http, version, cache] = await Promise.all([
        getPostgresMetrics(),
        getVisitorStats(),
        getAuditStats(),
        Promise.resolve(getMediaStats()),
        Promise.resolve(getSystemMetrics()),
        Promise.resolve(getHttpStats()),
        Promise.resolve(getRunningVersion()),
        Promise.resolve(getCacheHealth())
      ]);

      const { getStorageStats } = await import("./system");
      const storage = await getStorageStats();
      const backups = listBackups();

      res.json({
        success: true,
        config: {
          host: process.env.DB_HOST || "localhost",
          port: process.env.DB_PORT || "5432",
          database: process.env.DB_NAME || "tabe_football",
          user: process.env.DB_USER || "tabe_admin",
          nodeEnv: process.env.NODE_ENV || "development"
        },
        system,
        // p50/p95/p99 per route + heap series + event loop delay. In-process,
        // so it answers "which route is slow" and "is the loop starved",
        // which nginx's access log cannot.
        perf: { ...getPerfMetrics(), saveQueueWaiters: pendingSaveWaiters() },
        postgres,
        media,
        visitors,
        audit,
        http,
        version,
        cache,
        storage,
        backups
      });
    } catch (err: any) {
      logMessage("error", "api", "خطا در دریافت اطلاعات مانیتورینگ", err?.message || err);
      res.status(500).json({ success: false, message: "خطا در دریافت اطلاعات مانیتورینگ" });
    }
  });

  // ---------- ایجاد بکاپ ----------
  app.post("/api/diagnostics/backup", requirePermission("diagnostics"), async (req: Request, res: Response) => {
    try {
      const user = (req as any).user;
      logMessage("info", "api", "آغاز پشتیبان‌گیری از دیتابیس (pg_dump)");
      auditLog({ username: user?.username || "unknown", role: user?.role, action: "backup", method: "POST", path: "/api/diagnostics/backup", ip: getClientIp(req) });

      const r = await createDbBackup();
      if (!r.ok) {
        logMessage("error", "api", "خطا در پشتیبان‌گیری", r.error);
        return res.status(500).json({ success: false, message: `خطا در پشتیبان‌گیری [${r.stage}]: ${r.error}` });
      }

      logMessage("info", "api", `پشتیبان‌گیری با موفقیت انجام شد: ${r.file} (${Math.round(r.size / 1024)} KB)`);
      res.json({ success: true, message: "پشتیبان‌گیری با موفقیت انجام شد.", file: r.file, size: r.size });
    } catch (err: any) {
      logMessage("error", "api", "خطا در پشتیبان‌گیری", err?.message || err);
      res.status(500).json({ success: false, message: `خطا در پشتیبان‌گیری: ${err?.message || err}` });
    }
  });

  // ---------- بکاپ تصاویر (آرشیو uploads) ----------
  // 770MB on the live VPS takes minutes, so this starts a job and returns 202;
  // the panel polls /backup/job. Running it inside the request would be killed
  // by nginx's proxy_read_timeout long before tar finishes.
  const startJobRoute = (kind: "uploads" | "all", pathName: string) => async (req: Request, res: Response) => {
    const user = (req as any).user;
    const pre = preflightBackupDir();
    if (!pre.ok) {
      return res.status(500).json({ success: false, message: `خطا در پشتیبان‌گیری [filesystem]: ${pre.error}` });
    }
    if (!startBackupJob(kind)) {
      return res.status(409).json({ success: false, message: "یک پشتیبان‌گیری در حال اجراست. تا پایان آن صبر کنید.", job: backupJob });
    }
    auditLog({
      username: user?.username || "unknown",
      role: user?.role,
      action: kind === "all" ? "backup-all" : "backup-uploads",
      method: "POST",
      path: pathName,
      ip: getClientIp(req)
    });
    logMessage("info", "api", kind === "all" ? "آغاز بکاپ کامل (دیتابیس + تصاویر)" : "آغاز بکاپ تصاویر");
    res.status(202).json({ success: true, message: "پشتیبان‌گیری آغاز شد.", job: backupJob });
  };

  app.post("/api/diagnostics/backup/uploads", requirePermission("diagnostics"), startJobRoute("uploads", "/api/diagnostics/backup/uploads"));
  app.post("/api/diagnostics/backup/all", requirePermission("diagnostics"), startJobRoute("all", "/api/diagnostics/backup/all"));

  // ---------- وضعیت بکاپ جاری ----------
  app.get("/api/diagnostics/backup/job", requirePermission("diagnostics"), (_req: Request, res: Response) => {
    res.json({ success: true, job: backupJob });
  });

  // ---------- لیست بکاپ‌ها ----------
  app.get("/api/diagnostics/backups", requirePermission("diagnostics"), (_req: Request, res: Response) => {
    res.json({ success: true, backups: listBackups() });
  });

  // ---------- دانلود بکاپ ----------
  // URL intentionally ends with the backup name minus its extension, so the
  // server decides the type (backup_* -> .sql.gz, uploads_* -> .tar). Keeps the
  // route away from nginx's $block_path regexes too.
  app.get("/api/diagnostics/backup/download/:name", requirePermission("diagnostics"), (req: Request, res: Response) => {
    const name = String(req.params.name || "").replace(/[^a-zA-Z0-9._-]/g, "");
    const wantsChecksum = name.endsWith(".sha256");
    const base = wantsChecksum ? name.slice(0, -".sha256".length) : name;

    let fileName = base;
    if (/^backup_/.test(fileName)) {
      // The panel links the name without its extension; accept both the
      // stripped form and the real filename (legacy dumps are plain .sql).
      if (!/\.sql(\.gz)?$/.test(fileName)) fileName = `${fileName}.sql.gz`;
    } else if (/^uploads_/.test(fileName) && !fileName.endsWith(".tar")) {
      fileName = `${fileName}.tar`;
    }
    if (!DB_BACKUP_RE.test(fileName) && !UPLOADS_BACKUP_RE.test(fileName)) {
      return res.status(400).json({ success: false, message: "نام فایل نامعتبر است." });
    }
    if (wantsChecksum) fileName = `${fileName}.sha256`;

    const fullPath = path.join(BACKUPS_DIR, fileName);
    if (!fs.existsSync(fullPath) || !fullPath.startsWith(BACKUPS_DIR)) {
      return res.status(404).json({ success: false, message: "فایل یافت نشد." });
    }
    const stat = fs.statSync(fullPath);
    const isTar = UPLOADS_BACKUP_RE.test(fileName);
    const type = wantsChecksum ? "text/plain; charset=utf-8" : isTar ? "application/x-tar" : "application/gzip";
    res.setHeader("Content-Type", type);
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.setHeader("Content-Length", stat.size);
    res.setHeader("X-Accel-Buffering", "no");
    fs.createReadStream(fullPath).pipe(res);
  });

  // ---------- VACUUM / ANALYZE ----------
  app.post("/api/diagnostics/vacuum", requirePermission("diagnostics"), async (req: Request, res: Response) => {
    const user = (req as any).user;
    auditLog({ username: user?.username || "unknown", role: user?.role, action: "vacuum", method: "POST", path: "/api/diagnostics/vacuum", ip: getClientIp(req) });
    try {
      logMessage("info", "database", "شروع بهینه‌سازی دیتابیس: VACUUM (ANALYZE)");
      await pool.query("VACUUM (ANALYZE)");
      logMessage("info", "database", "بهینه‌سازی VACUUM (ANALYZE) با موفقیت انجام شد.");
      res.json({ success: true, message: "بهینه‌سازی VACUUM (ANALYZE) با موفقیت انجام شد." });
    } catch (e: any) {
      logMessage("warn", "database", "خطا در VACUUM", e?.message || e);
      res.status(500).json({ success: false, message: `خطا در اجرای VACUUM: ${e?.message || e}` });
    }
  });

  // ---------- اعمال فوری بازدیدهای انباشته (ادمین) ----------
  // شمارنده‌های نمایش هر ۳۰ دقیقه خودکار اعمال می‌شوند؛ این اندپوینت
  // همان فلاش را دستی اجرا می‌کند (تست‌ها و دکمه مدیریتی).
  app.post("/api/admin/views/flush", requirePermission("diagnostics"), async (req: Request, res: Response) => {
    const user = (req as any).user;
    auditLog({ username: user?.username || "unknown", role: user?.role, action: "views_flush", method: "POST", path: "/api/admin/views/flush", ip: getClientIp(req) });
    try {
      const result = await flushViewCountsNow();
      res.json({ success: true, ...result });
    } catch (e: any) {
      res.status(500).json({ success: false, message: `خطا در اعمال بازدیدها: ${e?.message || e}` });
    }
  });

  // ---------- ثبت بازدید صفحه (عمومی) ----------
  app.post("/api/visit", async (req: Request, res: Response) => {
    try {
      const { visitorId, page, referrer } = req.body || {};
      const userAgent = req.headers["user-agent"] || "";
      const cleanPage = String(page || "").slice(0, 300);
      const isBot = BOT_RE.test(userAgent) || !visitorId;

      await pool.query(
        `INSERT INTO public.visits (visitor_id, ip, user_agent, page, referrer, is_bot)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT DO NOTHING`,
        [
          String(visitorId || "").slice(0, 64) || null,
          getClientIp(req).slice(0, 64),
          String(userAgent).slice(0, 300),
          cleanPage,
          String(referrer || "").slice(0, 300) || null,
          isBot
        ]
      );
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ success: false, message: e?.message || "خطا در ثبت بازدید" });
    }
  });
}
