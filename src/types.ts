export interface NewsItem {
  id: string;
  title: string;
  summary: string;
  content: string;
  image: string;
  gallery?: string[];
  read_more?: { content?: string; content2?: string; images?: string[] } | null;
  category: 'pro-league' | 'league-1' | 'league-2' | 'hazfi-cup' | 'legionnaires' | 'transfers' | 'futsal';
  tags: string[];
  viewCount: number;
  createdAt: string;
  updatedAt?: string;
}

export interface MatchItem {
  id: string;
  teamHome: string;
  teamAway: string;
  teamHomeId?: string;
  teamAwayId?: string;
  teamHomeLogo: string;
  teamAwayLogo: string;
  scoreHome: number;
  scoreAway: number;
  status: 'not-started' | 'live' | 'finished' | 'archived';
  minutes?: string;
  period?: 'First Half' | 'HT' | 'Second Half' | string;
  league: 'pro-league' | 'league-1' | 'league-2' | 'hazfi-cup' | 'futsal' | string;
  // League-2 group split (الف/ب). Only meaningful when league === "league-2".
  // null/undefined = ungrouped (legacy behavior preserved everywhere).
  group?: "a" | "b" | null;
  date: string;
  time: string;
  venue: string;
  isPopular?: boolean;
  playerRatings?: Record<string, number>;
  mvpId?: string;
  
  // Custom multi-stage sports fields
  sport?: 'football' | 'futsal';
  stage?: 'Feature_Games' | 'Now_Games' | 'Finished_Games';
  season?: string;
  week?: string;
  referee?: string;
  odds?: string;
  previewDesc?: string;
  mediaInfo?: string;
  probableLineups?: { home: string[]; away: string[] };
  updatedAt?: string;
  events?: MatchEventItem[];
  stats?: any;
  teamStats?: any;
  scorersList?: MatchScorerItem[];
  lineups?: MatchLineup;
  winner?: string;
}

export interface MatchEventItem {
  id: string;
  type: 'goal' | 'assist' | 'penalty' | 'own-goal' | 'yellow-card' | 'red-card' | 'substitution' | 'missed-penalty' | 'injury' | 'var' | 'other';
  minute: string;
  team: 'home' | 'away';
  playerName: string;
  playerId?: string;
  player2Name?: string;
  player2Id?: string;
  details?: string;
}

export interface MatchScorerItem {
  scorerId?: string;
  scorerName: string;
  name?: string;
  goals: number;
  assistName?: string;
  assistId?: string;
  minute?: string;
}

export type MatchFormationKey =
  | "4-3-3" | "4-4-2" | "4-2-3-1" | "3-4-3" | "3-5-2" | "5-3-2" | "5-4-1";

export interface MatchLineupPlayer {
  id: string;
  name: string;
  // Natural post of the player (e.g. "مدافع", "GK"). Stays with the player
  // when swapped; it is NOT the tactical slot.
  position: string;
  rating?: number;
  // Explicit per-match role. Entries in home/away are starters, entries in
  // homeSubs/awaySubs are substitutes; the field only clarifies intent.
  role?: "starter" | "substitute";
  // Normalized pitch coordinates (0..100, HOME on the physical RIGHT half,
  // see matchcenter/formations.ts). Display hint; slot key is authoritative.
  x?: number;
  y?: number;
  // Tactical slot key within the side formation (e.g. "GK", "LCB", "CAM").
  // One slot holds at most one player; one player holds at most one slot.
  formation_slot?: string;
  captain?: boolean;
}

export interface MatchLineup {
  home: MatchLineupPlayer[];
  away: MatchLineupPlayer[];
  homeSubs?: MatchLineupPlayer[];
  awaySubs?: MatchLineupPlayer[];
  formationHome?: MatchFormationKey;
  formationAway?: MatchFormationKey;
}

export interface StandingRow {
  rank: number;
  team: string;
  teamName?: string; // Support direct teamName as fallback inside controller
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
}

export interface TransferItem {
  id: string;
  playerName: string;
  playerImage?: string;
  player_image?: string;
  fromTeam: string;
  toTeam: string;
  position: string;
  type: 'دائمی' | 'قرضی' | 'آزاد';
  date: string;
  fee: string;
  image?: string;
  details?: string;
  description?: string;
  viewCount?: number;
  createdAt?: string;
  created_at?: string;
  tags?: string[];
}

export interface LegionnaireItem {
  id: string;
  name: string;
  team: string;
  league: string;
  performance: string;
  rating: number;
  image: string;
  viewCount?: number;
  tags?: string[];
  
  // Extended fields loaded from DB
  teamLogo?: string;
  logo?: string;
  description?: string;
  summary?: string;
  nationality?: string;
  position?: string;
}

export interface GalleryPhoto {
  url: string;
  caption?: string;
  altText?: string;
  width?: number;
  height?: number;
}

export interface ImageItem {
  id: string;
  url: string;
  caption: string;
  title?: string;
  description?: string;
  tags: string[];
  width?: number;
  height?: number;
  fileSize?: number;
  altText?: string;
  photographer?: string;
  sourceUrl?: string;
  isFeatured?: boolean;
  viewCount?: number;
  createdAt?: string;
  photos?: GalleryPhoto[];
}

export interface StatsData {
  scorers: { rank: number; id?: string; name: string; team: string; goals: number; penalties: number }[];
  assists: { rank: number; id?: string; name: string; team: string; assists: number }[];
  cleansheets: { rank: number; id?: string; name: string; team: string; cleanSheets: number }[];
  ratings?: { rank: number; id?: string; name: string; team: string; rating: number }[];
}

export interface HeroSlideItem {
  id: string;
  image: string;
  title: string;
  subtitle: string;
  link: string;
  sourceType: "news" | "transfer" | "legionnaire" | "image" | "custom";
  sourceId?: string;
  active: boolean;
  sort_order: number;
  // Enriched on the server for the lite payload (source entity metadata, so
  // slides pointing at news outside the newest-60 slice still show real data).
  sourceViewCount?: number;
  sourceCreatedAt?: string;
  sourceCategory?: string;
}

export interface ContactSubmission {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  isRead?: boolean;
  createdAt: string;
}

export interface TeamItem {
  id: string;
  name: string;
  logo: string;
  founded?: string;
  recentForm?: string[];
  coverImage?: string;
  stadium?: string;
  stadiumCapacity?: string;
  coach?: string;
  established?: string;
  city?: string;
  titles?: string[];
  sport?: string;
  stats?: {
    played?: number;
    won?: number;
    drawn?: number;
    lost?: number;
    points?: number;
  };
  recentMatches?: { date: string; opponent: string; score: string; isHome: boolean }[];
  upcomingMatches?: { date: string; opponent: string; time: string; venue: string }[];
  isEliminated?: boolean;
  divisionKey?: string;
}

export interface PlayerItem {
  id: string;
  name: string;
  nameEn?: string | null;
  position: string;
  age: number | string;
  nationality: string;
  /** Manual TF-rating base on the 0-10 scale (null = auto from computed average). */
  baseRating?: number | null;
  /** Manual market snapshot; history grows via future valuation logic. */
  marketValue?: { value: number | null; base?: number | null; currency: string; changePct: number | null; history: { season: string; value: number }[] } | null;
  foot?: string;
  height?: string;
  teamId: string;
  teamName: string;
  image: string;
  seasonStats: {
    matches: number;
    goals: number;
    assists: number;
    cleanSheets?: number;
  };
  statsByTeam?: {
    teamId: string;
    teamName: string;
    matches: number;
    goals: number;
    assists: number;
    cleanSheets?: number;
  }[];
  matchesPlayed?: number;
  goals?: number;
  assists?: number;
  yellowCards?: number;
  redCards?: number;
  achievements?: string[];
  history?: { season: string; club: string; apps: number; goals: number }[];
  careerHistory?: {
    season: string;
    club: string;
    apps: number;
    goals: number;
    assists?: number;
    cleanSheets?: number;
    yellowCards?: number;
    redCards?: number;
    averageRating?: number;
  }[];
  averageRating?: number;
  ratingsHistory?: { matchId: string; matchOpponent: string; rating: number; date: string; isMvp?: boolean }[];
}

export interface SelectedCombinationPlayer {
  id: string;
  name: string;
  teamName: string;
  image: string;
  rating: number;
}

export interface SelectedCombination {
  id: string;
  leagueKey: string; // "pro-league" | "league-1" | "league-2"
  week: number;
  /** Season this XI belongs to ("season-1405"). Absent on legacy rows. */
  seasonId?: string | null;
  group?: string; // "a" | "b" — بازه گروه برای لیگ دسته دو (الف/ب)
  players: {
    gk?: SelectedCombinationPlayer | null;
    cb1?: SelectedCombinationPlayer | null;
    cb2?: SelectedCombinationPlayer | null;
    cb3?: SelectedCombinationPlayer | null;
    lm?: SelectedCombinationPlayer | null;
    cm1?: SelectedCombinationPlayer | null;
    cm2?: SelectedCombinationPlayer | null;
    cm3?: SelectedCombinationPlayer | null;
    rm?: SelectedCombinationPlayer | null;
    st1?: SelectedCombinationPlayer | null;
    st2?: SelectedCombinationPlayer | null;
    [key: string]: SelectedCombinationPlayer | null | undefined;
  };
}

export interface TeamTransferPlayer {
  id: string;
  playerName: string;
  playerImage?: string;
  fromTeam: string;
  toTeam: string;
  status: 'قطعی' | 'احتمالی' | 'قرضی';
}

export interface CoachItem {
  id: string;
  name: string;
  image: string;
  teamId: string;
  teamName: string;
  nationality: string;
  age: number | string;
  biography?: string;
  seasonStats: {
    matches: number;
    wins: number;
    draws: number;
    losses: number;
    winRate: number;
    goalsFor: number;
    goalsAgainst: number;
  };
  baseMatches?: number;
  baseWins?: number;
  baseDraws?: number;
  baseLosses?: number;
  titles?: string[];
  coachingStyle?: string;
  teamHistory?: {
    teamId: string;
    teamName: string;
    startYear: string;
    endYear: string;
    role: string;
  }[];
  licenseLevel?: string;
  experienceYears?: number;
  recentForm?: string[];
  careerHistory?: {
    season: string;
    club: string;
    apps: number;
    wins: number;
    draws: number;
    losses: number;
    goalsFor: number;
    goalsAgainst: number;
    winRate: number;
  }[];
}

export type TeamTransferLeague = "pro-league" | "league-1" | "league-2";

export interface TeamTransferItem {
  id: string;
  teamName: string;
  teamLogo?: string;
  league?: TeamTransferLeague;
  incomings: TeamTransferPlayer[];
  outgoings: TeamTransferPlayer[];
  probables: TeamTransferPlayer[];
}

export type AdType = "banner" | "slot" | "popup" | "floating" | "bottom_bar" | "slide_in";

export interface AdItem {
  id: string;
  type: AdType;
  name: string;
  placement: string;
  title: string;
  promo: string;
  description: string;
  linkUrl: string;
  imageUrl: string;
  btnText: string;
  width: number;
  height: number;
  priority: number;
  startDate: string;
  endDate: string;
  isActive: boolean;
  settings: Record<string, any>;
  viewCount: number;
  clickCount: number;
}

export interface LiveGoal {
  id: string;
  scoringTeam: string;
  scorerName: string;
  minute: string;
  teamHome: string;
  scoreHome: number;
  scoreAway: number;
  teamAway: string;
}

