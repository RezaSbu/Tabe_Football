import { describe, expect, it } from "vitest";
import {
  NO_CLUB_DEST,
  NO_CLUB_SOURCE,
  buildClubMovements,
  buildTeamTransferBoard,
  filterClubMovements,
  getActiveSeasonId,
  getSeasonHalfCutoff,
  mapSeasonOptions,
  paginateMovements,
  parseHalfFilter,
  resolveCurrentHalf,
  resolveSeasonFilter,
  sortClubMovements,
  type ClubMovement,
} from "./movementBoard";

const teams = [
  { id: "t-pro", name: "پرسپولیس", logo: "p.png", divisionKey: "pro-league" },
  { id: "t-pro2", name: "استقلال", logo: "e.png", divisionKey: "pro-league" },
  { id: "t-l1", name: "سایپا", logo: "s.png", divisionKey: "league-1" },
  { id: "t-l2a", name: "شهرداری بندرعباس", logo: "b.png", divisionKey: "league-2-group-a" },
  { id: "t-l2b", name: "شهروند", logo: "sh.png", divisionKey: "league-2-group-b" },
  { id: "t-same", name: "بدون جابه‌جایی", logo: "x.png", divisionKey: "pro-league" },
  { id: "t-empty", name: "تیم خالی", logo: "y.png", divisionKey: "league-1" },
];

const seasons = [
  { id: "season-1405", name: "1405", isActive: true, status: "current", halfSeasonCutoff: null as string | null },
  { id: "season-1404", name: "1404", isActive: false, status: "archived", halfSeasonCutoff: null as string | null },
];

const players = [
  { id: "p1", name: "علی رضایی", image: "p1.png", position: "مهاجم" },
  { id: "p2", name: "مهدی کریمی", image: "p2.png", position: "هافبک" },
  { id: "p3", name: "اسماعیل آزاد", image: "", position: "مدافع" },
];
const coaches = [{ id: "c1", name: "یحیی گل‌محمدی", image: "c1.png", position: "سرمربی" }];

const baseDb = () => ({
  teams,
  seasons,
  players,
  coaches,
  playerMovements: [
    { id: "m1", playerId: "p1", fromTeamId: "t-pro", toTeamId: "t-l1", seasonId: "season-1405", movementDate: "2026-11-14", note: "create", createdAt: "2026-11-14T10:00:00.000Z" },
    { id: "m2", playerId: "p2", fromTeamId: null, toTeamId: "t-l2a", seasonId: "season-1405", movementDate: "2026-11-13", note: "create", createdAt: "2026-11-13T10:00:00.000Z" },
    { id: "m3", playerId: "p3", fromTeamId: "t-pro2", toTeamId: null, seasonId: "season-1405", movementDate: "2026-11-12", note: "release", createdAt: "2026-11-12T10:00:00.000Z" },
    { id: "m4", playerId: "p1", fromTeamId: null, toTeamId: null, seasonId: "season-1405", movementDate: "2026-11-11", note: null, createdAt: "2026-11-11T10:00:00.000Z" },
    { id: "m6", playerId: "p1", fromTeamId: "t-pro", toTeamId: "t-pro", seasonId: "season-1405", movementDate: "2026-11-09", note: "create", createdAt: "2026-11-09T10:00:00.000Z" },
    { id: "m7", playerId: "p2", fromTeamId: "t-l1", toTeamId: "t-l2a", seasonId: "season-1405", movementDate: "2026-11-08", note: "create", createdAt: "2026-11-08T10:00:00.000Z" },
    { id: "m8", playerId: "p1", fromTeamId: null, toTeamId: "t-l1", seasonId: "season-1404", movementDate: "2026-11-07", note: "create", createdAt: "2026-11-07T10:00:00.000Z" },
    { id: "m9", playerId: "p3", fromTeamId: "t-same", toTeamId: "t-same", seasonId: "season-1405", movementDate: "2026-11-06", note: "create", createdAt: "2026-11-06T10:00:00.000Z" },
  ],
  coachMovements: [
    { id: "m5", coachId: "c1", fromTeamId: "t-l2b", toTeamId: "t-pro", seasonId: "season-1405", movementDate: "2026-11-10", note: "create", createdAt: "2026-11-10T10:00:00.000Z" },
  ],
});

const ids = (rows: Array<{ id: string }>) => rows.map((r) => r.id);

describe("movementBoard feed", () => {
  it("merges players and coaches, enriches names/logos, and includes note=create rows", () => {
    const movements = buildClubMovements(baseDb());
    expect(movements).toHaveLength(9);
    const m1 = movements.find((m) => m.id === "m1")!;
    expect(m1).toMatchObject({
      kind: "player",
      personName: "علی رضایی",
      personImage: "p1.png",
      position: "مهاجم",
      fromTeamName: "پرسپولیس",
      fromTeamLogo: "p.png",
      toTeamName: "سایپا",
      toTeamLogo: "s.png",
      seasonName: "1405",
      note: "create",
    });
    const m5 = movements.find((m) => m.id === "m5")!;
    expect(m5).toMatchObject({
      kind: "coach",
      personName: "یحیی گل‌محمدی",
      fromTeamName: "شهروند",
      toTeamName: "پرسپولیس",
    });
    expect(movements.map((m) => m.id)).toEqual(["m1", "m2", "m3", "m4", "m5", "m6", "m7", "m8", "m9"]);
  });

  it("sorts newest first and breaks ties on createdAt then kind then id", () => {
    const mk = (id: string, kind: "player" | "coach", movementDate: string | null, createdAt: string | null): ClubMovement => ({
      id,
      kind,
      personId: id,
      personName: id,
      personImage: "",
      position: "",
      fromTeamId: null,
      fromTeamName: null,
      fromTeamLogo: "",
      toTeamId: null,
      toTeamName: null,
      toTeamLogo: "",
      seasonId: "season-1405",
      seasonName: "1405",
      movementDate,
      note: null,
      createdAt,
    });
    const sorted = sortClubMovements([
      mk("a", "player", "2026-11-10", "2026-11-10T08:00:00.000Z"),
      mk("b", "player", "2026-11-10", "2026-11-10T09:00:00.000Z"),
      mk("c", "coach", "2026-11-10", "2026-11-10T09:00:00.000Z"),
      mk("d", "coach", "2026-11-11", null),
      mk("e", "player", null, null),
    ]);
    // Newest movementDate first; same date: newer createdAt; same timestamp:
    // coach before player (kind asc); null dates last.
    expect(ids(sorted)).toEqual(["d", "c", "b", "a", "e"]);

    // Date objects (as returned by pg for timestamp columns) normalize the same way.
    const db = baseDb();
    db.playerMovements[0] = { ...db.playerMovements[0], movementDate: new Date("2026-11-14T00:00:00.000Z") as any };
    const built = buildClubMovements(db);
    expect(built[0].movementDate).toBe("2026-11-14T00:00:00.000Z");
  });
});

describe("movementBoard filters", () => {
  it("filters by league and normalizes league-2 groups", () => {
    const db = baseDb();
    const all = buildClubMovements(db);
    const inSeason = (league: string, kind = "all") =>
      ids(filterClubMovements(all, teams, { seasonId: "season-1405", league, kind }).items);

    // Cross-league m1 appears in both, m7 appears in both; same-club m6 stays.
    expect(inSeason("pro-league")).toEqual(["m1", "m3", "m5", "m6", "m9"]);
    expect(inSeason("league-1")).toEqual(["m1", "m7"]);
    // Free-agent m2 uses the destination club's group-a league; m5 uses group-b.
    expect(inSeason("league-2")).toEqual(["m2", "m5", "m7"]);
    expect(inSeason("league-2-group-a")).toEqual(["m2", "m5", "m7"]);
    // Both-sides-null m4 only appears in "all".
    expect(inSeason("all")).toEqual(["m1", "m2", "m3", "m4", "m5", "m6", "m7", "m9"]);
    expect(inSeason("pro-league")).not.toContain("m4");
  });

  it("keeps counts for the whole season/league/search scope before kind filtering", () => {
    const db = baseDb();
    const all = buildClubMovements(db);
    const coaches = filterClubMovements(all, teams, { seasonId: "season-1405", kind: "coach" });
    expect(ids(coaches.items)).toEqual(["m5"]);
    expect(coaches.counts).toEqual({ player: 7, coach: 1 });

    const playersOnly = filterClubMovements(all, teams, { seasonId: "season-1405", kind: "player" });
    expect(playersOnly.items.every((m) => m.kind === "player")).toBe(true);
    expect(playersOnly.items).toHaveLength(7);
    expect(playersOnly.counts).toEqual({ player: 7, coach: 1 });
  });

  it("searches names and clubs with Persian normalization", () => {
    const db = baseDb();
    const all = buildClubMovements(db);
    const byPerson = filterClubMovements(all, teams, { seasonId: "season-1405", q: "مهدي" });
    expect(ids(byPerson.items)).toEqual(["m2", "m7"]);
    const byClub = filterClubMovements(all, teams, { seasonId: "season-1405", q: "بندرعباس" });
    expect(ids(byClub.items)).toEqual(["m2", "m7"]);
    const byCoach = filterClubMovements(all, teams, { seasonId: "season-1405", q: "گل‌محمدی" });
    expect(ids(byCoach.items)).toEqual(["m5"]);
    const none = filterClubMovements(all, teams, { seasonId: "season-1405", q: "ناموجود" });
    expect(none.items).toHaveLength(0);
    expect(none.counts).toEqual({ player: 0, coach: 0 });
  });

  it("resolves the active season by default and supports all/archived seasons", () => {
    expect(getActiveSeasonId(seasons)).toBe("season-1405");
    expect(resolveSeasonFilter(seasons, undefined)).toBe("season-1405");
    expect(resolveSeasonFilter(seasons, "")).toBe("season-1405");
    expect(resolveSeasonFilter(seasons, "all")).toBe("all");
    expect(resolveSeasonFilter(seasons, "season-1404")).toBe("season-1404");
    expect(resolveSeasonFilter([], undefined)).toBe("all");

    const all = buildClubMovements(baseDb());
    expect(ids(filterClubMovements(all, teams, { seasonId: resolveSeasonFilter(seasons, undefined) }).items)).not.toContain("m8");
    expect(ids(filterClubMovements(all, teams, { seasonId: "season-1404" }).items)).toEqual(["m8"]);
    expect(filterClubMovements(all, teams, { seasonId: "all" }).items).toHaveLength(9);
  });
});

describe("movementBoard pagination", () => {
  it("pages 20 at a time with stable, duplicate-free slices", () => {
    const items = Array.from({ length: 45 }, (_, i) => ({ id: `row-${String(i + 1).padStart(2, "0")}` }));
    const p1 = paginateMovements(items, 1, 20);
    expect(p1).toMatchObject({ total: 45, page: 1, limit: 20, totalPages: 3 });
    expect(p1.items).toHaveLength(20);
    const p2 = paginateMovements(items, "2", "20");
    expect(p2).toMatchObject({ page: 2, totalPages: 3 });
    const p3 = paginateMovements(items, 3, undefined);
    expect(p3).toMatchObject({ page: 3, limit: 20 });
    expect(p3.items).toHaveLength(5);
    const seen = [...p1.items, ...p2.items, ...p3.items].map((r) => r.id);
    expect(new Set(seen).size).toBe(45);
  });

  it("clamps out-of-range pages/limits and handles empty results", () => {
    const items = Array.from({ length: 25 }, (_, i) => ({ id: String(i) }));
    expect(paginateMovements(items, 0, 20).page).toBe(1);
    expect(paginateMovements(items, 99, 20).page).toBe(2);
    expect(paginateMovements(items, 1, 500).limit).toBe(100);
    const empty = paginateMovements([], 5, 20);
    expect(empty).toMatchObject({ total: 0, page: 1, limit: 20, totalPages: 1, items: [] });
  });
});

describe("movementBoard team projection", () => {
  const teamById = (rows: ReturnType<typeof buildTeamTransferBoard>, id: string) =>
    rows.find((row) => row.id === id);

  const withCutoff = (seasonId: string, cutoff: string | null) => {
    const db = baseDb();
    db.seasons = db.seasons.map((s) => (s.id === seasonId ? { ...s, halfSeasonCutoff: cutoff } : s));
    return db;
  };

  it("derives player arrivals/departures only and excludes coach movements", () => {
    const rows = buildTeamTransferBoard(baseDb());
    // Only teams with at least one attributable player movement show up.
    // t-l2b only had a coach departure, so it disappears from the board.
    expect(ids(rows)).toEqual(["t-pro2", "t-pro", "t-l1", "t-l2a"]);
    expect(teamById(rows, "t-l2b")).toBeUndefined();
    expect(teamById(rows, "t-same")).toBeUndefined();
    expect(teamById(rows, "t-empty")).toBeUndefined();

    const allEntries = rows.flatMap((r) => [...r.incomings, ...r.outgoings]);
    expect(allEntries.every((e) => e.kind === "player")).toBe(true);
    expect(allEntries.map((e) => e.movementId)).not.toContain("m5");

    const pro = teamById(rows, "t-pro")!;
    expect(pro.league).toBe("pro-league");
    // Coach arrival m5 is excluded; only the player departure remains.
    expect(pro.incomings).toHaveLength(0);
    expect(pro.outgoings.map((e) => e.movementId)).toEqual(["m1"]);
    expect(pro.outgoings[0]).toMatchObject({ playerName: "علی رضایی", toTeam: "سایپا" });

    // Release -> destination is the explicit "no club" label.
    const pro2 = teamById(rows, "t-pro2")!;
    expect(pro2.outgoings).toHaveLength(1);
    expect(pro2.outgoings[0]).toMatchObject({ movementId: "m3", toTeam: NO_CLUB_DEST, fromTeam: "استقلال" });

    // Free agent -> source is the explicit "no club" label.
    const l2a = teamById(rows, "t-l2a")!;
    expect(l2a.league).toBe("league-2");
    expect(l2a.incomings.map((e) => e.fromTeam)).toContain(NO_CLUB_SOURCE);
    expect(l2a.incomings.map((e) => e.movementId)).toEqual(["m2", "m7"]);
    // Cross-league m7 also appears as an outgoing at the source club.
    expect(teamById(rows, "t-l1")!.outgoings.map((e) => e.movementId)).toContain("m7");
  });

  it("omits rows with no club on either side and filters by season", () => {
    const rows1405 = buildTeamTransferBoard(baseDb(), "season-1405");
    const allMovementIds = rows1405.flatMap((r) => [...r.incomings, ...r.outgoings].map((e) => e.movementId));
    expect(allMovementIds).not.toContain("m4");
    expect(allMovementIds).not.toContain("m6");
    expect(allMovementIds).not.toContain("m8");
    expect(allMovementIds).not.toContain("m5");

    const rows1404 = buildTeamTransferBoard(baseDb(), "season-1404");
    expect(ids(rows1404)).toEqual(["t-l1"]);
    expect(rows1404[0].incomings).toHaveLength(1);
    expect(rows1404[0].incomings[0]).toMatchObject({ movementId: "m8", fromTeam: NO_CLUB_SOURCE, toTeam: "سایپا" });

    // Default = active season (1405).
    expect(ids(buildTeamTransferBoard(baseDb()))).toEqual(ids(rows1405));

    // Explicit all includes both seasons.
    const rowsAll = buildTeamTransferBoard(baseDb(), "all");
    const l1 = teamById(rowsAll, "t-l1")!;
    expect(l1.incomings.map((e) => e.movementId)).toEqual(expect.arrayContaining(["m1", "m8"]));
  });

  it("splits players into first/second half using each season's cutoff date", () => {
    const db = withCutoff("season-1405", "2026-11-10");
    const first = buildTeamTransferBoard(db, "season-1405", "first");
    const firstIds = first.flatMap((r) => [...r.incomings, ...r.outgoings].map((e) => e.movementId));
    // Only m7 (2026-11-08) is on/before the cutoff; m1/m2/m3 are after it.
    expect(firstIds).toEqual(["m7", "m7"]);
    const l1First = teamById(first, "t-l1")!;
    expect(l1First.incomings.map((e) => e.movementId)).toEqual([]);
    expect(l1First.outgoings.map((e) => e.movementId)).toEqual(["m7"]);
    expect(teamById(first, "t-l2a")!.incomings.map((e) => e.movementId)).toEqual(["m7"]);

    const second = buildTeamTransferBoard(db, "season-1405", "second");
    const secondIds = second.flatMap((r) => [...r.incomings, ...r.outgoings].map((e) => e.movementId));
    expect(new Set(secondIds)).toEqual(new Set(["m1", "m2", "m3"]));
    expect(ids(second)).toEqual(["t-pro2", "t-pro", "t-l1", "t-l2a"]);
    expect(teamById(second, "t-l2a")!.incomings.map((e) => e.movementId)).toEqual(["m2"]);
    expect(teamById(second, "t-pro")!.outgoings.map((e) => e.movementId)).toEqual(["m1"]);
    expect(teamById(second, "t-pro2")!.outgoings.map((e) => e.movementId)).toEqual(["m3"]);

    // Without a cutoff all movements fall into the first half; second is empty.
    const noCutoffFirst = buildTeamTransferBoard(baseDb(), "season-1405", "first");
    expect(ids(noCutoffFirst)).toEqual(ids(buildTeamTransferBoard(baseDb(), "season-1405", "all")));
    expect(buildTeamTransferBoard(baseDb(), "season-1405", "second")).toEqual([]);
  });

  it("uses each season's own cutoff when viewing all seasons", () => {
    const db = withCutoff("season-1405", "2026-11-10");
    db.seasons = db.seasons.map((s) =>
      s.id === "season-1404" ? { ...s, halfSeasonCutoff: "2026-11-06" } : s
    );
    // m8 is dated 2026-11-07, after season-1404's cutoff -> second half.
    const first = buildTeamTransferBoard(db, "all", "first");
    expect(first.flatMap((r) => [...r.incomings, ...r.outgoings].map((e) => e.movementId))).toEqual(["m7", "m7"]);

    const second = buildTeamTransferBoard(db, "all", "second");
    const l1 = teamById(second, "t-l1")!;
    expect(l1.incomings.map((e) => e.movementId)).toEqual(expect.arrayContaining(["m1", "m8"]));
    expect(second.flatMap((r) => [...r.incomings, ...r.outgoings].map((e) => e.movementId))).not.toContain("m7");
  });

  it("resolves current half and exposes cutoff metadata", () => {
    const db = withCutoff("season-1405", "2026-11-20");
    expect(getSeasonHalfCutoff(db.seasons, "season-1405")).toBe("2026-11-20");
    expect(getSeasonHalfCutoff(db.seasons, "all")).toBeNull();
    expect(getSeasonHalfCutoff(db.seasons, "season-1404")).toBeNull();
    expect(parseHalfFilter("first")).toBe("first");
    expect(parseHalfFilter("second")).toBe("second");
    expect(parseHalfFilter("all")).toBe("all");
    expect(parseHalfFilter("bogus")).toBeNull();

    expect(resolveCurrentHalf(db.seasons, "season-1405", new Date("2026-11-20T10:00:00Z"))).toBe("first");
    expect(resolveCurrentHalf(db.seasons, "season-1405", new Date("2026-11-21T10:00:00Z"))).toBe("second");
    expect(resolveCurrentHalf(db.seasons, "all", new Date("2026-11-21T10:00:00Z"))).toBe("second");
    expect(resolveCurrentHalf(baseDb().seasons, "season-1405", new Date("2027-01-01T00:00:00Z"))).toBe("first");

    const opts = mapSeasonOptions(db.seasons);
    expect(opts.find((s: any) => s.id === "season-1405")?.halfSeasonCutoff).toBe("2026-11-20");
    expect(opts.find((s: any) => s.id === "season-1404")?.halfSeasonCutoff).toBeNull();
  });
});
