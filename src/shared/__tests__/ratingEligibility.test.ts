import { describe, it, expect } from "vitest";
import {
  collectRecordedTeamMatches,
  hasRecordedTeamLineup,
  isRatingEligible,
  normalizeSeasonIdValue,
  ratingAverage,
  recordedMatchesForTeam,
  recordedScopeKey,
  requiredAppearances,
  totalRecordedMatchesForTeam,
} from "../ratingEligibility";

const teams = [
  { id: "t1", name: "تیم الف", divisionKey: "pro-league" },
  { id: "t2", name: "تیم ب", divisionKey: "league-2-group-a" },
  { id: "t3", name: "تیم ج", divisionKey: "league-2-group-b" },
];

const finishedMatch = (over: Record<string, unknown>) => ({
  status: "finished",
  league: "pro-league",
  seasonId: "season-1405",
  teamHomeId: "t1",
  teamHome: "تیم الف",
  teamAwayId: "t2",
  teamAway: "تیم ب",
  lineups: { home: [{ id: "p1", name: "بازیکن" }], away: [] },
  ...over,
});

describe("requiredAppearances / isRatingEligible", () => {
  it("requires ceil(2/3 * recorded matches)", () => {
    expect(requiredAppearances(0)).toBe(0);
    expect(requiredAppearances(1)).toBe(1);
    expect(requiredAppearances(3)).toBe(2);
    expect(requiredAppearances(4)).toBe(3);
    expect(requiredAppearances(11)).toBe(8);
    expect(requiredAppearances(12)).toBe(8);
  });

  it("requires appearances at the two-thirds threshold, a rating and a denominator", () => {
    expect(isRatingEligible({ appearances: 2, ratingCount: 1, recordedTeamMatches: 3 })).toBe(true);
    expect(isRatingEligible({ appearances: 1, ratingCount: 1, recordedTeamMatches: 3 })).toBe(false);
    expect(isRatingEligible({ appearances: 4, ratingCount: 0, recordedTeamMatches: 3 })).toBe(false);
    expect(isRatingEligible({ appearances: 4, ratingCount: 2, recordedTeamMatches: 0 })).toBe(false);
  });

  it("computes averages only from a positive sample", () => {
    expect(ratingAverage(24, 3)).toBe(8);
    expect(ratingAverage(0, 0)).toBeNull();
    expect(ratingAverage(Number.NaN, 2)).toBeNull();
  });
});

describe("hasRecordedTeamLineup", () => {
  it("accepts starters or bench on the requested side only", () => {
    expect(hasRecordedTeamLineup({ home: [{ id: "p1" }], away: [] }, "home")).toBe(true);
    expect(hasRecordedTeamLineup({ home: [{ id: "p1" }], away: [] }, "away")).toBe(false);
    expect(hasRecordedTeamLineup({ home: [], away: [], awaySubs: [{ id: "p2" }] }, "away")).toBe(true);
    expect(hasRecordedTeamLineup('{"home":[{"id":"p1"}],"away":[]}', "home")).toBe(true);
    expect(hasRecordedTeamLineup(null, "home")).toBe(false);
  });
});

describe("season id helpers", () => {
  it("normalizes season ids", () => {
    expect(normalizeSeasonIdValue("1405")).toBe("season-1405");
    expect(normalizeSeasonIdValue("season-1405")).toBe("season-1405");
    expect(normalizeSeasonIdValue("")).toBeNull();
  });
});

describe("collectRecordedTeamMatches", () => {
  it("counts only finished non-auto matches with lineup data on the team side", () => {
    const counts = collectRecordedTeamMatches(
      [
        finishedMatch({ id: "m1" }),
        // away side has no lineup -> not counted for t2
        finishedMatch({ id: "m2", lineups: { home: [{ id: "p1" }], away: [] } }),
        // auto-finished is ignored
        finishedMatch({ id: "m3", isAutoFinished: true }),
        // live matches are ignored
        finishedMatch({ id: "m4", status: "live" }),
        // bench-only away side counts for t2
        finishedMatch({
          id: "m5",
          lineups: { home: [], away: [], awaySubs: [{ id: "p9", name: "ذخیره" }] },
        }),
      ],
      teams,
      "season-1405"
    );
    expect(recordedMatchesForTeam(counts, teams[0], "season-1405", "league")).toBe(2);
    expect(recordedMatchesForTeam(counts, { id: "t2" }, "season-1405", "league")).toBe(1);
    expect(recordedMatchesForTeam(counts, teams[2], "season-1405", "league")).toBe(0);
  });

  it("separates cup and league buckets and league-2 groups", () => {
    const counts = collectRecordedTeamMatches(
      [
        finishedMatch({
          id: "cup1",
          league: "hazfi-cup",
          teamHomeId: "t2",
          teamHome: "تیم ب",
          teamAwayId: "t3",
          teamAway: "تیم ج",
          lineups: { home: [{ id: "p1" }], away: [] },
        }),
        finishedMatch({
          id: "l2a",
          league: "league-2",
          group: "a",
          teamHomeId: "t2",
          teamHome: "تیم ب",
          teamAwayId: "t3",
          teamAway: "تیم ج",
          lineups: { home: [{ id: "p1" }], away: [{ id: "p2" }] },
        }),
      ],
      teams,
      "season-1405"
    );
    expect(recordedMatchesForTeam(counts, teams[1], "season-1405", "league")).toBe(1);
    expect(recordedMatchesForTeam(counts, teams[2], "season-1405", "league")).toBe(1);
    expect(recordedMatchesForTeam(counts, teams[1], "season-1405", "cup")).toBe(1);
    expect(recordedMatchesForTeam(counts, teams[2], "season-1405", "cup")).toBe(0);
    expect(recordedMatchesForTeam(counts, teams[1], "season-1404", "league")).toBe(0);
  });

  it("sums across seasons for the all-time boards", () => {
    const counts = collectRecordedTeamMatches(
      [
        finishedMatch({ id: "s1", seasonId: "season-1404" }),
        finishedMatch({ id: "s2", seasonId: "season-1405" }),
        finishedMatch({ id: "s3", seasonId: "season-1405" }),
      ],
      teams,
      "season-1405"
    );
    expect(totalRecordedMatchesForTeam(counts, teams[0], "league")).toBe(3);
    expect(recordedScopeKey("t1", "1405", "pro-league", "")).toBe("t1~season-1405~pro-league~");
  });
});
