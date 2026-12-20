import express, { Express, Request, Response } from "express";
import { loadDB } from "../state";
import { buildWeekRatings, weekNumberOf } from "../../shared/totwRatings";

/**
 * Public, slim week-ratings feed for the Team-of-the-Week widgets.
 *
 * `/api/data?lite=1` strips match.lineups (the home first paint does not need
 * them), so the client cannot compute real week ratings from the bulk payload.
 * This endpoint reads the full in-memory matches on the server and returns
 * only `{ playerId: rating }` for the requested season/league/group/week.
 */
export function registerTotwRoutes(app: Express) {
  app.get("/api/totw-ratings", (req: Request, res: Response) => {
    const { league, group, week, seasonId } = req.query as Record<string, string | undefined>;
    const leagueKey = String(league || "").trim();
    const weekNum = weekNumberOf(week);
    if (!leagueKey || !weekNum) {
      return res.json({ success: true, ratings: {} });
    }
    const currentDB = loadDB();
    const matches = Array.isArray(currentDB?.matches) ? currentDB.matches : [];
    const map = buildWeekRatings(
      matches,
      leagueKey,
      String(group || ""),
      weekNum,
      seasonId || null
    );
    const ratings: Record<string, number> = {};
    for (const [playerId, rating] of map) ratings[playerId] = rating;
    res.setHeader("Cache-Control", "public, max-age=30");
    return res.json({ success: true, ratings });
  });
}
