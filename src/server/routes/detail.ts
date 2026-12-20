import express, { Express, Request, Response } from "express";
import { loadDB } from "../state";
import { recordView, VIEW_BOT_RE } from "../services/viewTracker";
import { normalizePersianString } from "../utils/persian";
import { toPlainText } from "../../shared/richText";
import {
  buildPlayerIdentityIndex,
  isDuplicatePlayerName,
  isSamePlayer,
} from "../../shared/playerIdentity";
import { resolveMatchTeamIds } from "../../shared/teamMatch";
import {
  tagEqualsTeamName,
  tagWordsInPlayerName,
  tagMentionsBothTeams,
  normTag,
} from "../../shared/newsRelated";

export function registerDetailRoutes(app: Express) {
  // Phase 5: slim season/history embeds for profile pages. All reads come
  // from memory (populated by recalc + fetch); team/season names are resolved
  // server-side so clients never need extra lookups.
  const slimSeasons = (db: any) =>
    (db.seasons || []).map((s: any) => ({ id: s.id, name: s.name, label: s.label || null, isActive: !!s.isActive, status: s.status || null }));
  const teamNameOf = (db: any, id: any): string | null => {
    if (id == null || id === "") return null;
    const t = (db.teams || []).find((t: any) => String(t.id) === String(id));
    return t ? t.name || null : null;
  };
  const seasonOf = (db: any, seasonId: any): { seasonName: string | null; seasonLabel: string | null } => {
    if (!seasonId) return { seasonName: null, seasonLabel: null };
    const s = (db.seasons || []).find((s: any) => String(s.id) === String(seasonId));
    if (!s) return { seasonName: null, seasonLabel: null };
    return { seasonName: s.name || null, seasonLabel: s.label || null };
  };
  const withNames = (db: any, m: any) => ({
    ...m,
    fromTeamName: teamNameOf(db, m.fromTeamId),
    toTeamName: teamNameOf(db, m.toTeamId),
    ...seasonOf(db, m.seasonId),
  });
  // Coach season rows enriched with the played-for club's same-season team
  // record (points/rank for Championship context). In-memory only.
  const coachSeasonWithTeam = (db: any, rows: any[]) =>
    rows.map((r: any) => {
      const t = (db.teamSeasonStats || []).find(
        (x: any) => String(x.seasonId) === String(r.seasonId) && String(x.teamId) === String(r.teamId)
      );
      return t ? { ...r, teamPoints: t.points, teamRank: t.rank, teamPlayed: t.played } : r;
    });
  app.post("/api/detail/:type/:id/view", async (req: Request, res: Response) => {
    if (VIEW_BOT_RE.test(req.headers["user-agent"] || "")) {
      return res.json({ success: true, skipped: true });
    }

    const db = loadDB();
    const { type, id } = req.params;
    let item: any = null;

    if (type === "news") {
      item = (db.news || []).find((n: any) => String(n.id) === String(id));
    } else if (type === "team") {
      item = (db.teams || []).find((t: any) => String(t.id) === String(id));
    } else if (type === "player") {
      item = (db.players || []).find((p: any) => String(p.id) === String(id));
    } else if (type === "match") {
      const sports = ["football", "futsal"];
      const stages = ["Feature_Games", "Now_Games", "Finished_Games"];
      for (const sp of sports) {
        for (const st of stages) {
          item = (db[`${sp}_${st}`] || []).find((m: any) => String(m.id) === String(id));
          if (item) break;
        }
        if (item) break;
      }
      if (!item) item = (db.matches || []).find((m: any) => String(m.id) === String(id));
    } else if (type === "coach") {
      item = (db.coaches || []).find((c: any) => String(c.id) === String(id));
    } else if (type === "legionnaire") {
      item = (db.legionnaires || []).find((l: any) => String(l.id) === String(id));
    } else if (type === "transfer") {
      item = (db.transfers || []).find((t: any) => String(t.id) === String(id));
    } else if (type === "image") {
      item = (db.images || []).find((i: any) => String(i.id) === String(id));
    }

    if (item) {
      const viewTableMap: Record<string, any> = {
        news: "news", team: "teams", player: "players", match: "matches",
        coach: "coaches", legionnaire: "legionnaires", transfer: "transfers", image: "images",
      };
      const table = viewTableMap[type] || "news";
      recordView(table, item.id);
      return res.json({ success: true, queued: true, viewCount: item.viewCount });
    }
    return res.status(404).json({ success: false, message: "یافت نشد." });
  });
  app.get("/api/detail/news/:id", (req: Request, res: Response) => {
    const db = loadDB();
    const rawId = String(req.params.id);

    if (rawId.startsWith("transfer-det-") || rawId.startsWith("transfer-slide-")) {
      const trId = rawId.replace("transfer-det-", "").replace("transfer-slide-", "");
      const item = (db.transfers || []).find((t: any) => String(t.id) === String(trId));
      if (item) {
        return res.json({ success: true, data: {
          id: rawId,
          title: `نقل و انتقال: ${item.playerName} به ${item.toTeam} پیوست`,
          summary: `${item.playerName} از ${item.fromTeam} به ${item.toTeam} منتقل شد.`,
          content: item.description || item.details || "",
          image: item.playerImage || item.player_image || item.image || "",
          category: "transfers",
          createdAt: item.createdAt || item.created_at || new Date().toISOString(),
          viewCount: item.viewCount || 0,
          tags: item.tags || [item.playerName, item.fromTeam, item.toTeam],
          _type: "transfer",
          _transferId: item.id,
        }});
      }
      return res.status(404).json({ success: false, message: "نقل و انتقال یافت نشد." });
    }

    if (rawId.startsWith("legionnaire-det-")) {
      const legId = rawId.replace("legionnaire-det-", "");
      const item = (db.legionnaires || []).find((l: any) => String(l.id) === String(legId));
      if (item) {
        return res.json({ success: true, data: {
          id: rawId,
          title: `لژیونر: ${item.name}`,
          summary: `${item.name} در ${item.team || ""} (${item.league || ""})`,
          content: item.performance || item.description || item.details || "",
          image: item.image || "",
          category: "legionnaires",
          createdAt: item.createdAt || item.created_at || new Date().toISOString(),
          viewCount: item.viewCount || 0,
          tags: item.tags || [item.name, item.team, item.league],
          _type: "legionnaire",
          _legionnaireId: item.id,
        }});
      }
      return res.status(404).json({ success: false, message: "لژیونر یافت نشد." });
    }

    const item = (db.news || []).find((n: any) => String(n.id) === String(rawId));
    if (item) {
      res.json({ success: true, data: item });
    } else {
      res.status(404).json({ success: false, message: "خبر یافت نشد." });
    }
  });

  app.get("/api/detail/team/:id", (req: Request, res: Response) => {
    const db = loadDB();
    const item = (db.teams || []).find((t: any) => String(t.id) === String(req.params.id));
    if (item) {
      const teamPlayers = (db.players || []).filter((p: any) =>
        p.teamId === item.id || (p.teamName && item.name && normalizePersianString(p.teamName) === normalizePersianString(item.name))
      );
      const teamCoaches = (db.coaches || []).filter((c: any) =>
        c.teamId === item.id || (c.teamName && item.name && normalizePersianString(c.teamName) === normalizePersianString(item.name))
      );
      const normTeamName = normalizePersianString(item.name || "");
      const teamNews = (db.news || [])
        .filter((n: any) => {
          if (!n || !item.name) return false;
          const haystack = `${toPlainText(n.title)} ${toPlainText(n.summary)} ${toPlainText(n.content)} ${(n.tags || []).join(" ")}`;
          return normalizePersianString(haystack).includes(normTeamName);
        })
        .sort((a: any, b: any) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")))
        .slice(0, 3);
      res.json({ success: true, data: { ...item, players: teamPlayers, coaches: teamCoaches, news: teamNews, seasonRows: (db.teamSeasonStats || []).filter((r: any) => String(r.teamId) === String(req.params.id)), seasons: slimSeasons(db) } });
    } else {
      res.status(404).json({ success: false, message: "تیم یافت نشد." });
    }
  });

  app.get("/api/detail/player/:id", (req: Request, res: Response) => {
    const db = loadDB();
    const item = (db.players || []).find((p: any) => String(p.id) === String(req.params.id));
    if (item) {
      const index = buildPlayerIdentityIndex(db.players || []);
      const memberships = db.teamMemberships || [];
      const duplicateName = isDuplicatePlayerName(item.name, index);
      const same = (ref: { id?: any; name?: any }, side: "home" | "away" | null, match: any) =>
        isSamePlayer({ ...ref, side }, item, match, index, memberships);

      const playerMatches = (db.matches || []).filter((m: any) => {
        const normTeamName = normalizePersianString(item.teamName || "");
        const teamMatch =
          (item.teamId && (String(m.teamHomeId) === String(item.teamId) || String(m.teamAwayId) === String(item.teamId))) ||
          (normTeamName && (
            normalizePersianString(m.teamHome || "") === normTeamName ||
            normalizePersianString(m.teamAway || "") === normTeamName
          ));
        // Duplicate names share nothing by default: only personal evidence counts.
        if (!duplicateName && teamMatch) return true;

        const lineups = m.lineups || { home: [], away: [] };
        const inLineup = (lineups.home || []).some(
          (lp: any) => lp && same({ id: lp.id, name: lp.name }, "home", m)
        ) || (lineups.away || []).some(
          (lp: any) => lp && same({ id: lp.id, name: lp.name }, "away", m)
        ) || (lineups.homeSubs || []).some(
          (lp: any) => lp && same({ id: lp.id, name: lp.name }, "home", m)
        ) || (lineups.awaySubs || []).some(
          (lp: any) => lp && same({ id: lp.id, name: lp.name }, "away", m)
        );
        if (inLineup) return true;

        const events = m.events || [];
        const inEvents = events.some(
          (ev: any) => ev && (same({ id: ev.playerId, name: ev.playerName }, ev.team, m) || same({ id: ev.player2Id, name: ev.player2Name }, ev.team, m))
        );
        if (inEvents) return true;

        const scorers = m.scorersList || [];
        return scorers.some(
          (sc: any) => sc && (same({ id: sc.scorerId, name: sc.scorerName || sc.name }, null, m) || same({ id: sc.assistId, name: sc.assistName || sc.assist }, null, m))
        );
      });

      playerMatches.sort((a: any, b: any) => String(b.date || "").localeCompare(String(a.date || "")));
      const seasonRows = (db.playerSeasonStats || []).filter((r: any) => String(r.playerId) === String(req.params.id));
      const movements = (db.playerMovements || []).filter((m: any) => String(m.playerId) === String(req.params.id)).map((m: any) => withNames(db, m));
      res.json({ success: true, data: { ...item, relatedMatches: playerMatches.slice(0, 20), seasonRows, movements, seasons: slimSeasons(db) } });
    } else {
      res.status(404).json({ success: false, message: "بازیکن یافت نشد." });
    }
  });

  app.get("/api/detail/match/:id", (req: Request, res: Response) => {
    const db = loadDB();
    const sports = ["football", "futsal"];
    const stages = ["Feature_Games", "Now_Games", "Finished_Games"];
    let match = null;

    for (const sp of sports) {
      for (const st of stages) {
        const arrKey = `${sp}_${st}`;
        match = (db[arrKey] || []).find((m: any) => String(m.id) === String(req.params.id));
        if (match) break;
      }
      if (match) break;
    }

    if (!match) {
      match = (db.matches || []).find((m: any) => String(m.id) === String(req.params.id));
    }

    if (match) {
      // Phase-2 perf: match view needs only this match; the 1.2MB
      // players+teams tables are resolved via the dedicated lookup below.
      // Most stored matches have no team ids yet, so resolve them against the
      // teams table here (never guess /team/:id from the display name on the
      // client). A missing team record yields null.
      const { homeId, awayId } = resolveMatchTeamIds(db.teams || [], match);
      res.json({
        success: true,
        data: { match: { ...match, teamHomeId: homeId, teamAwayId: awayId } },
      });
    } else {
      res.status(404).json({ success: false, message: "مسابقه یافت نشد." });
    }
  });

  // Phase-2 perf: lightweight player/team lookup for a match's lineup ids,
  // replacing the old full-table embeds in GET /api/detail/match/:id.
  app.get("/api/detail/match/:id/participants", (req: Request, res: Response) => {
    const db = loadDB();
    const wanted = new Set(
      String(req.query.ids || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 60)
    );
    if (wanted.size === 0) return res.json({ success: true, data: { players: [], teams: [] } });
    const players = (db.players || [])
      .filter((p: any) => wanted.has(String(p.id)))
      .map((p: any) => ({
        id: p.id,
        name: p.name,
        teamId: p.teamId,
        teamName: p.teamName,
        position: p.position,
        image: p.image,
        seasonStats: p.seasonStats,
      }));
    const teamIds = new Set<string>();
    players.forEach((p: any) => { if (p.teamId) teamIds.add(String(p.teamId)); });
    const teams = (db.teams || [])
      .filter((t: any) => teamIds.has(String(t.id)))
      .map((t: any) => ({ id: t.id, name: t.name, logo: t.logo }));
    res.json({ success: true, data: { players, teams } });
  });

  app.get("/api/detail/coach/:id", (req: Request, res: Response) => {
    const db = loadDB();
    const item = (db.coaches || []).find((c: any) => String(c.id) === String(req.params.id));
    if (item) {
      const seasonRows = coachSeasonWithTeam(db, (db.coachSeasonStats || []).filter((r: any) => String(r.coachId) === String(req.params.id)));
      const movements = (db.coachMovements || []).filter((m: any) => String(m.coachId) === String(req.params.id)).map((m: any) => withNames(db, m));
      res.json({ success: true, data: { ...item, teamName: item.teamName || teamNameOf(db, item.teamId), seasonRows, movements, seasons: slimSeasons(db) } });
    } else {
      res.status(404).json({ success: false, message: "مربی یافت نشد." });
    }
  });

  app.get("/api/detail/legionnaire/:id", (req: Request, res: Response) => {
    const db = loadDB();
    const item = (db.legionnaires || []).find((l: any) => String(l.id) === String(req.params.id));
    if (item) {
      res.json({ success: true, data: item });
    } else {
      res.status(404).json({ success: false, message: "لژیونر یافت نشد." });
    }
  });

  app.get("/api/detail/transfer/:id", (req: Request, res: Response) => {
    const db = loadDB();
    const item = (db.transfers || []).find((t: any) => String(t.id) === String(req.params.id));
    if (item) {
      res.json({ success: true, data: item });
    } else {
      res.status(404).json({ success: false, message: "نقل و انتقال یافت نشد." });
    }
  });

  app.get("/api/detail/image/:id", (req: Request, res: Response) => {
    const db = loadDB();
    const item = (db.images || []).find((i: any) => String(i.id) === String(req.params.id));
    if (item) {
      res.json({ success: true, data: item });
    } else {
      res.status(404).json({ success: false, message: "تصویر یافت نشد." });
    }
  });

  // Unified Related News API for Player, Coach, Team, and Match
  app.get("/api/related-news/:type/:id", (req: Request, res: Response) => {
    const db = loadDB();
    const { type, id } = req.params;
    const limit = Math.min(parseInt(req.query.limit as string) || 10, 50);

    let entityName = "";
    let entityTeamName = "";

    if (type === "match") {
      const match = (db.matches || []).find((m: any) => String(m.id) === String(id));
      if (!match) return res.status(404).json({ success: false, message: "مسابقه یافت نشد." });

      const home = match.teamHome || "";
      const away = match.teamAway || "";
      if (!home || !away) {
        return res.json({ success: true, data: [] });
      }

      // Match news: the news must carry the tag of BOTH teams at once
      // (exact team-name tags). Text keywords are not used for match news.
      const matchedNews = (db.news || [])
        .filter((n: any) => n && tagMentionsBothTeams(n, home, away))
        .sort((a: any, b: any) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));

      const seen = new Set<string>();
      const unique = matchedNews.filter((n: any) => {
        if (seen.has(n.id)) return false;
        seen.add(n.id);
        return true;
      });

      return res.json({ success: true, data: unique.slice(0, limit) });
    }

    if (type === "player") {
      const player = (db.players || []).find((p: any) => String(p.id) === String(id));
      if (!player) return res.status(404).json({ success: false, message: "بازیکن یافت نشد." });
      entityName = player.name || "";
      entityTeamName = player.teamName || "";
    } else if (type === "coach") {
      const coach = (db.coaches || []).find((c: any) => String(c.id) === String(id));
      if (!coach) return res.status(404).json({ success: false, message: "مربی یافت نشد." });
      entityName = coach.name || "";
      entityTeamName = coach.teamName || "";
    } else if (type === "team") {
      const team = (db.teams || []).find((t: any) => String(t.id) === String(id));
      if (!team) return res.status(404).json({ success: false, message: "تیم یافت نشد." });
      entityName = team.name || "";
    } else {
      return res.status(400).json({ success: false, message: "نوع نامعتبر." });
    }

    if (!entityName) {
      return res.json({ success: true, data: [] });
    }

    const normName = normalizePersianString(entityName);
    const normTeamName = entityTeamName ? normalizePersianString(entityTeamName) : "";
    const nameIsDuplicate = (type === "player" || type === "coach") &&
      isDuplicatePlayerName(
        entityName,
        buildPlayerIdentityIndex([...(db.players || []), ...(db.coaches || [])])
      );

    const matchedNews = (db.news || [])
      .filter((n: any) => {
        if (!n) return false;
        const tags = (n.tags || []).map((t: string) => normTag(t)).filter(Boolean);

        if (type === "team") {
          // Team news rule: TAG ONLY. The tag must be the team name itself.
          // No keyword/text matching.
          return tags.some((t: string) => tagEqualsTeamName(t, entityName));
        }

        if (type === "player") {
          // Player news rule: TAG ONLY, fuzzy. Every word of the tag must
          // appear in the profile name ("حسین حسینی" matches "سید حسین حسینی").
          // No keyword/text matching.
          return tags.some((t: string) => tagWordsInPlayerName(t, entityName));
        }

        // Coach: legacy combined behavior (text keywords + tags), unchanged.
        // Check name in title + summary + content
        const haystack = normalizePersianString(`${toPlainText(n.title)} ${toPlainText(n.summary)} ${toPlainText(n.content)}`);
        const nameHit = normName && haystack.includes(normName);
        const teamHit = normTeamName && haystack.includes(normTeamName);
        // A duplicated name alone proves nothing: require the team to be mentioned too.
        if (nameHit && (!nameIsDuplicate || teamHit)) return true;
        if (!nameIsDuplicate && teamHit) return true;

        // Check name in tags
        const tagNameHit = tags.some((t: string) => t && (t === normName || t.includes(normName) || normName.includes(t)));
        const tagTeamHit = normTeamName && tags.some((t: string) => t && (t === normTeamName || t.includes(normTeamName) || normTeamName.includes(t)));
        if (tagNameHit && (!nameIsDuplicate || tagTeamHit)) return true;
        if (!nameIsDuplicate && tagTeamHit) return true;

        return false;
      })
      .sort((a: any, b: any) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));

    // Deduplicate by id
    const seen = new Set<string>();
    const unique = matchedNews.filter((n: any) => {
      if (seen.has(n.id)) return false;
      seen.add(n.id);
      return true;
    });

    res.json({ success: true, data: unique.slice(0, limit) });
  });
}
