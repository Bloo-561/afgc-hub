// src/shared/api.d.ts
//
// The contract between the renderer (UI) and the main process.
// Every IPC channel is "<namespace>:<method>" and is typed here once.
// Types only — this file produces no JavaScript.

/* ───────────────────────── Common ───────────────────────── */

export type GameStatus = 'active' | 'pending' | 'blocked' | 'placeholder';

export interface OkResult {
  ok: boolean;
  message: string;
}

export interface JobRef {
  jobId: string;
}

/* ───────────────────────── App / settings ───────────────────────── */

export interface MigrationReport {
  from: number;
  to: number;
  ranAt: number;
  backupFile: string | null;
  lines: string[];
  durationMs: number;
}

export interface AppInfo {
  version: string;
  dbPath: string;
  dbSizeBytes: number;
  userDataPath: string;
  backupDir: string;
  platform: string;
  schemaVersion: number;
  migrationReport: MigrationReport | null;
  counts: { tournaments: number; events: number; players: number; sets: number; games: number };
}

export interface GameLinkGroup {
  /** Short name the games share, e.g. "SG2E". */
  label: string;
  /** The game the others will count as (the one with the most events). */
  canonical: { gameId: number; name: string; events: number };
  others: Array<{ gameId: number; name: string; events: number }>;
}

export interface AppSettings {
  startggTokenSet: boolean;
  startggTokenPreview: string;
  liquipediaTokenSet: boolean;
  liquipediaTokenPreview: string;
  /** Discovery: skip events smaller than this. */
  discoverMinEntrants: number;
  /** Discovery: include online tournaments. */
  discoverIncludeOnline: boolean;
  /** After imports, rebuild ratings for the affected games automatically. */
  autoRecompute: boolean;
  /** Mark tournaments finalized automatically once every event is complete on start.gg. */
  autoFinalize: boolean;
  /** Take a backup automatically before big operations. */
  autoBackup: boolean;
  /** Rankings defaults. */
  rankingActiveDays: number;
  rankingMinSets: number;
  /** Last game opened on the rankings page. */
  lastRankingGameId: number | null;
  /** Folder with country flag PNGs used by Top 8 graphics exports ('' = the app's own copy). */
  flagsFolder: string;
}

/* ───────────────────────── Jobs ───────────────────────── */

export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface Job {
  id: string;
  kind: string;
  title: string;
  status: JobStatus;
  current: number;
  total: number;
  message: string;
  log: string[];
  startedAt: number | null;
  finishedAt: number | null;
  result?: unknown;
  error?: string;
}

/* ───────────────────────── Dashboard / search ───────────────────────── */

export interface TournamentCard {
  tournamentId: number;
  name: string;
  slug: string | null;
  startAt: number | null;
  endAt: number | null;
  city: string | null;
  countryCode: string | null;
  isOnline: boolean;
  attendees: number | null;
  url: string | null;
  finalized: boolean;
  isCustom: boolean;
  region: string | null;
  eventCount: number;
  games: string[];
  status: 'upcoming' | 'live' | 'needs-results' | 'complete';
  /** Side tournaments folded into this one. */
  sideTournaments?: number;
}

export interface AttentionItem {
  kind: 'needs-results' | 'pending-games' | 'missing-standings' | 'ratings-stale' | 'no-token' | 'unassigned-events';
  title: string;
  detail: string;
  count: number;
  /** IDs of the tournaments involved, when relevant. */
  tournamentIds?: number[];
}

export interface RecentResult {
  eventId: number;
  eventName: string;
  tournamentName: string;
  tournamentId: number;
  gameName: string | null;
  date: number | null;
  entrants: number | null;
  winner: { discriminator: string; gamertag: string; prefix: string; country: string } | null;
}

export interface DashboardData {
  counts: { tournaments: number; events: number; players: number; sets: number; trackedGames: number };
  live: TournamentCard[];
  upcoming: TournamentCard[];
  needsResults: TournamentCard[];
  attention: AttentionItem[];
  recentResults: RecentResult[];
  ratingsComputedAt: number | null;
  calendar: Array<{ day: string; tournaments: Array<{ id: number; name: string; status: TournamentCard['status'] }> }>;
}

export interface DigestPlayer {
  discriminator: string;
  gamertag: string;
  prefix: string;
  country: string;
}

export interface DigestEvent {
  eventId: number;
  tournamentId: number;
  tournament: string;
  event: string;
  game: string;
  date: number;
  entrants: number;
  tier: string | null;
  type: string | null;
  online: boolean;
  /** A weekly or monthly (only its winner is listed). */
  recurring: boolean;
  top: Array<DigestPlayer & { placement: number }>;
  score: number;
}

export interface WeekDigest {
  from: number;
  to: number;
  /** Majors and other events first (strongest first), then weeklies/monthlies. */
  events: DigestEvent[];
  /** Sets the winner had under a 30% chance of winning by current world ratings. */
  upsets: Array<{ eventId: number; tournamentId: number; game: string; tournament: string; round: string; score: string; chance: number; winner: DigestPlayer; loser: DigestPlayer }>;
  /** Ready to post, with flag emoji. */
  post: string;
}

export type HealthOpen =
  | { kind: 'player'; id: string; gameId?: number }
  | { kind: 'tournament'; id: number }
  | { kind: 'page'; page: string; params: Record<string, unknown> };

export interface HealthItem {
  label: string;
  sub: string;
  open: HealthOpen;
  /** A second thing to open (the other account of a possible duplicate). */
  alt?: HealthOpen;
}

export interface HealthCheck {
  id: string;
  title: string;
  /** Why it matters. */
  why: string;
  /** Where you fix it. */
  fix: string;
  severity: 'high' | 'medium' | 'low';
  count: number;
  /** Up to 60 of them. */
  items: HealthItem[];
}

export interface HealthReport {
  checks: HealthCheck[];
  at: number;
}

export interface SearchHit {
  kind: 'player' | 'tournament' | 'game';
  id: string;
  title: string;
  subtitle: string;
}

/* ───────────────────────── Tournaments ───────────────────────── */

export interface TournamentQuery {
  search?: string;
  status?: 'all' | 'upcoming' | 'live' | 'needs-results' | 'complete' | 'custom';
  region?: string;
  gameId?: number;
  year?: number;
}

export interface TournamentList {
  rows: TournamentCard[];
  counts: Record<string, number>;
  regions: Array<{ region: string; count: number }>;
  years: number[];
}

export interface EventRow {
  eventId: number;
  tournamentId: number;
  name: string;
  slug: string | null;
  gameId: number | null;
  gameName: string | null;
  gameStatus: GameStatus | null;
  entrants: number | null;
  startAt: number | null;
  isOnline: boolean;
  isCustom: boolean;
  url: string | null;
  standingsCount: number;
  setsCount: number;
  dqCount: number;
  circuits: Array<{ circuitId: number; name: string; tier: string | null; region: string | null }>;
  winner: { discriminator: string; gamertag: string } | null;
  /** Set when the event belongs to a side tournament shown with its main one. */
  fromTournament?: { id: number; name: string } | null;
  /** The tier used for ratings (yours if set, else from bracket strength): SP … D, or '—'. */
  tier: string | null;
  computedTier: string | null;
  tierManual: boolean;
  /** Weekly / Monthly / Showmatch / '' (normal) / null (not known). */
  tierType: string | null;
  typeManual: boolean;
  /** Liquipedia's tier (1, 2, 3 …) when the event was matched. */
  lpTier: string | null;
  /** Why the computed tier and Liquipedia's disagree, if they do. */
  tierNote: string | null;
}

export interface SideBracketTournament {
  id: number;
  name: string;
  startAt: number | null;
  events: number;
}

export interface SideBracketsOverview {
  /** Main tournaments with their side tournaments. */
  linked: Array<{ main: SideBracketTournament; sides: SideBracketTournament[] }>;
  /** Tournaments that look like the side events of another one, not linked yet. */
  suggestions: Array<{ side: SideBracketTournament; main: SideBracketTournament }>;
  /** Every start.gg tournament, to link two by hand. */
  tournaments: Array<{ id: number; name: string; startAt: number | null }>;
}

export interface TournamentDetail extends TournamentCard {
  timezone: string | null;
  events: EventRow[];
  /** The main tournament, when this one holds its side events. */
  parent?: { id: number; name: string } | null;
  /** Side tournaments whose events are listed here. */
  sides?: Array<{ id: number; name: string; slug: string | null }>;
  /** A tournament this one looks like the side events of. */
  suggestedParent?: { id: number; name: string } | null;
  /** A tournament that looks like this one's side events. */
  suggestedSide?: { id: number; name: string } | null;
}

export interface StandingRow {
  placement: number;
  discriminator: string;
  gamertag: string;
  prefix: string;
  country: string;
  twitter: string;
  wins: number;
  losses: number;
}

export interface SetRow {
  setId: string;
  round: string;
  phase: string;
  phaseGroup: string;
  score: string;
  isDq: boolean;
  winner: string;
  p1: { discriminator: string; gamertag: string; score: number | null };
  p2: { discriminator: string; gamertag: string; score: number | null };
}

/* ───────────────────────── start.gg import ───────────────────────── */

export interface ImportPreviewEvent {
  id: number;
  name: string;
  slug: string;
  gameId: number | null;
  gameName: string;
  gameStatus: GameStatus | 'new';
  /** Game used after placeholder/name matching. */
  resolvedGameId: number | null;
  resolvedGameName: string | null;
  entrants: number | null;
  startAt: number | null;
  state: string | null;
  isOnline: boolean;
  alreadyImported: boolean;
  /** Pre-selected in the UI. Blocked games are never selected or importable. */
  selected: boolean;
  blocked: boolean;
}

export interface ImportPreview {
  tournament: {
    id: number;
    name: string;
    slug: string;
    startAt: number | null;
    endAt: number | null;
    city: string | null;
    countryCode: string | null;
    isOnline: boolean;
    attendees: number | null;
    url: string;
    alreadyImported: boolean;
    /** On your block list: nothing from it is imported. */
    blocked?: boolean;
  };
  events: ImportPreviewEvent[];
  hiddenBlocked: number;
  /** Games in this tournament you haven't tracked or blocked yet. */
  newGames?: Array<{ gameId: number; name: string; status: 'new' | 'pending'; events: number }>;
}

export interface DiscoverQuery {
  from: number;
  to: number;
  gameIds?: number[];
  minEntrants?: number;
  includeOnline?: boolean;
}

export interface DiscoverTournament {
  id: number;
  name: string;
  slug: string;
  startAt: number | null;
  endAt: number | null;
  city: string | null;
  countryCode: string | null;
  isOnline: boolean;
  attendees: number | null;
  alreadyImported: boolean;
  events: Array<{ id: number; name: string; gameId: number; gameName: string; entrants: number | null; alreadyImported: boolean; state: string | null }>;
}

export interface DiscoverResult {
  tournaments: DiscoverTournament[];
  scannedPages: number;
  hiddenBlocked: number;
}

export interface ImportRequest {
  slug: string;
  eventIds: number[];
}

export interface SeedEntrant {
  discriminator: string;
  gamertag: string;
  /** From start.gg's entrant list (used when the player isn't in your data yet). */
  prefix?: string;
  state?: string;
  country?: string;
}

export interface SeedRow {
  seed: number;
  discriminator: string;
  gamertag: string;
  prefix: string;
  country: string;
  rating: number | null;
  rd: number | null;
  score: number | null;
  worldRank: number | null;
  sets: number;
  /** State / province from the player's start.gg profile, if public. */
  state?: string;
}

export interface SeedResult {
  eventName: string;
  tournamentName: string;
  gameId: number | null;
  gameName: string | null;
  rows: SeedRow[];
}

/* ───────────────────────── Games ───────────────────────── */

export interface GameRow {
  gameId: number;
  name: string;
  abbr: string;
  status: GameStatus;
  logoUrl: string | null;
  eventCount: number;
  tournamentCount: number;
  playerCount: number;
  setCount: number;
  lastEventAt: number | null;
  characterCount: number;
  aliasOf: number | null;
  aliasCount: number;
  /** When it went on the block list (blocked games only). */
  blockedAt?: number | null;
}

export interface GameDetail extends GameRow {
  characters: Array<{ id: number; name: string; imageUrl: string | null; fullImagePath: string | null }>;
  recentEvents: Array<{ eventId: number; tournamentId: number; name: string; tournamentName: string; startAt: number | null; entrants: number | null }>;
  topPlayers: RankingRow[];
  aliases: Array<{ gameId: number; name: string }>;
  eventsByYear: Array<{ year: number; events: number; entrants: number }>;
}

export interface BlockResult {
  blocked: number;
  deletedEvents: number;
  deletedSets: number;
  deletedResults: number;
  message: string;
}

export interface StartggGameHit {
  id: number;
  name: string;
  status: GameStatus | null;
}

/* ───────────────────────── Players ───────────────────────── */

export interface PlayerQuery {
  search?: string;
  country?: string;
  gameId?: number;
  sort?: 'name' | 'recent' | 'events';
  page?: number;
  pageSize?: number;
}

export interface PlayerListRow {
  discriminator: string;
  gamertag: string;
  prefix: string;
  country: string;
  twitter: string;
  events: number;
  lastEventAt: number | null;
  games: string[];
  hasCustom: boolean;
  isCustom: boolean;
}

export interface PlayerPage {
  rows: PlayerListRow[];
  total: number;
}

export interface PlayerProfile {
  discriminator: string;
  gamertag: string;
  prefix: string;
  country: string;
  pronouns: string;
  twitter: string;
  bluesky: string;
  /** Raw start.gg values and manual overrides, for editing. */
  source: { gamertag: string; prefix: string; country: string; pronouns: string; twitter: string; bluesky: string };
  overrides: { gamertag: string; prefix: string; country: string; pronouns: string; twitter: string; bluesky: string };
  lastSynced: number | null;
  isCustom: boolean;
  startggUrl: string | null;
  ratings: Array<{ gameId: number; gameName: string; rating: number; rd: number; score: number; worldRank: number | null; sets: number; wins: number; losses: number; lastEventAt: number | null }>;
  results: Array<{ eventId: number; tournamentId: number; eventName: string; tournamentName: string; gameName: string | null; placement: number; entrants: number | null; date: number | null }>;
  characters: Array<{ gameId: number; gameName: string; characterId: number; name: string; imageUrl: string | null }>;
}

export interface PlayerPatch {
  gamertag?: string | null;
  prefix?: string | null;
  country?: string | null;
  pronouns?: string | null;
  twitter?: string | null;
  bluesky?: string | null;
}

/* ───────────────────────── Rankings ───────────────────────── */

export interface RankingQuery {
  gameId: number;
  region?: string;
  country?: string;
  search?: string;
  activeDays?: number;
  minSets?: number;
  includeUnranked?: boolean;
  sort?: 'score' | 'rating' | 'sets' | 'winrate' | 'recent';
  page?: number;
  pageSize?: number;
}

export interface RankingRow {
  discriminator: string;
  gamertag: string;
  prefix: string;
  country: string;
  /** Most common country of the offline events they attend. */
  homeCountry: string | null;
  region: string | null;
  /** True when `region` comes from homeCountry rather than the player's own country. */
  regionInferred: boolean;
  twitter: string;
  rating: number;
  rd: number;
  score: number;
  sets: number;
  wins: number;
  losses: number;
  events: number;
  lastEventAt: number | null;
  daysSinceLastEvent: number | null;
  setsLastYear: number;
  eventsLastYear: number;
  crossRegionSets: number;
  bestPlacement: number | null;
  top8s: number;
  /** Latest placement good enough for the world list (by the event's tier), or null. */
  qualifiedAt: number | null;
  worldRank: number | null;
  regionRank: number | null;
  previousRank: number | null;
  eligible: boolean;
}

export interface RankingPage {
  rows: RankingRow[];
  total: number;
  eligibleTotal: number;
  ratedTotal: number;
  computedAt: number | null;
  regionCounts: Record<string, number>;
  countries: string[];
  params: { activeDays: number; minSets: number; halfLifeDays: number; conservativeK: number };
}

export interface RatedGame {
  gameId: number;
  name: string;
  abbr: string;
  logoUrl: string | null;
  ratedPlayers: number;
  activePlayers: number;
  lastEventAt: number | null;
}

export interface TopPlayersByGame {
  game: RatedGame;
  players: RankingRow[];
}

export interface OpponentRef {
  discriminator: string;
  gamertag: string;
  prefix: string;
  country: string;
  rating: number | null;
  worldRank: number | null;
}

export interface PlayerRatingDetail {
  gameId: number;
  player: RankingRow;
  history: Array<{ at: number; rating: number; rd: number; rank: number | null }>;
  results: Array<{ eventId: number; placement: number; entrants: number | null; date: number | null; eventName: string; tournamentName: string; online: number; countryCode: string | null }>;
  recentSets: Array<{ setId: string; date: number | null; eventId: number; eventName: string; tournamentName: string; round: string; score: string; won: boolean; opponent: OpponentRef }>;
  bestWins: PlayerRatingDetail['recentSets'];
  toughestOpponents: Array<{ discriminator: string; gamertag: string; prefix: string; country: string; wins: number; losses: number; lastPlayed: number; worldRank: number | null }>;
  vsTop10: { wins: number; losses: number };
  vsTop50: { wins: number; losses: number };
}

export interface HeadToHead {
  a: RankingRow | null;
  b: RankingRow | null;
  aWins: number;
  bWins: number;
  aWinProbability: number | null;
  sets: Array<{ setId: string; winner: string; score: string; round: string; date: number | null; eventName: string; tournamentName: string; dq: number }>;
}

export interface RatingStatus {
  needsRebuild: boolean;
  computedAt: number | null;
  modelVersion: string;
}

/* ───────────────────────── Backups ───────────────────────── */

export interface BackupInfo {
  file: string;
  name: string;
  size: number;
  createdAt: number;
  reason: string;
}

/* ───────────────────────── The API surface ───────────────────────── */

export interface AfgcApi {
  app: {
    info(): Promise<AppInfo>;
    openExternal(url: string): Promise<void>;
    openPath(path: string): Promise<void>;
    dismissMigrationReport(): Promise<void>;
    saveTextFile(defaultName: string, content: string, filters?: Array<{ name: string; extensions: string[] }>): Promise<string | null>;
    copyText(text: string): Promise<void>;
    /** Seeding workbook for Google Sheets / Excel; returns the saved path or null. */
    saveSeedingSheet(result: SeedResult): Promise<string | null>;
  };
  settings: {
    get(): Promise<AppSettings>;
    update(patch: Partial<AppSettings>): Promise<AppSettings>;
    setToken(kind: 'startgg' | 'liquipedia', token: string | null): Promise<AppSettings>;
    testStartgg(): Promise<OkResult>;
    /** One-time import of the tokens and blocked-game names the old version kept in browser storage. */
    adoptLegacyTokens(tokens: { startgg?: string | null; liquipedia?: string | null; blockedGames?: string[] | null }): Promise<AppSettings>;
  };
  jobs: {
    list(): Promise<Job[]>;
    cancel(id: string): Promise<void>;
    clearFinished(): Promise<void>;
  };
  dashboard: {
    overview(): Promise<DashboardData>;
    weekDigest(from: number, to: number): Promise<WeekDigest>;
    health(): Promise<HealthReport>;
    search(query: string): Promise<SearchHit[]>;
  };
  tournaments: {
    list(query: TournamentQuery): Promise<TournamentList>;
    get(id: number): Promise<TournamentDetail | null>;
    standings(eventId: number): Promise<StandingRow[]>;
    sets(eventId: number): Promise<SetRow[]>;
    setFinalized(id: number, finalized: boolean): Promise<OkResult>;
    setRegion(id: number, region: string | null): Promise<OkResult>;
    remove(id: number): Promise<OkResult>;
    removeEvent(eventId: number): Promise<OkResult>;
    setEventGame(eventId: number, gameId: number): Promise<OkResult>;
    setEventTier(eventId: number, tier: string | null, type: string | null): Promise<OkResult>;
    /** Make a tournament part of another (side events), or null to stand alone. */
    link(id: number, parentId: number | null, exact?: boolean): Promise<OkResult>;
    linkCandidates(id: number): Promise<Array<{ id: number; name: string; startAt: number | null }>>;
    /** Swap roles: this side tournament becomes the main one. */
    swapMain(sideId: number): Promise<OkResult>;
    dismissSideSuggestion(id: number): Promise<OkResult>;
    sideBrackets(): Promise<SideBracketsOverview>;
  };
  importer: {
    preview(urlOrSlug: string): Promise<ImportPreview>;
    importTournaments(requests: ImportRequest[]): Promise<JobRef>;
    refreshTournament(id: number): Promise<JobRef>;
    refreshEvent(eventId: number): Promise<JobRef>;
    updateUnfinished(): Promise<JobRef>;
    discover(query: DiscoverQuery): Promise<DiscoverResult>;
    seedEvent(eventUrlOrSlug: string): Promise<SeedResult>;
  };
  games: {
    list(): Promise<GameRow[]>;
    detail(gameId: number): Promise<GameDetail | null>;
    setStatus(gameIds: number[], status: Exclude<GameStatus, 'placeholder'>, options?: { purgeData?: boolean }): Promise<BlockResult>;
    update(gameId: number, patch: { abbr?: string; name?: string }): Promise<OkResult>;
    setAlias(aliasId: number, canonicalId: number | null): Promise<OkResult>;
    /** Groups of tracked games that look like versions or duplicate listings of one game. */
    linkSuggestions(): Promise<GameLinkGroup[]>;
    /** Makes every game in each group count as its main game. */
    linkGroups(groups: Array<{ canonicalId: number; aliasIds: number[] }>): Promise<OkResult>;
    searchStartgg(query: string): Promise<StartggGameHit[]>;
    add(gameId: number, name: string): Promise<OkResult>;
    refreshFromStartgg(gameId: number): Promise<OkResult>;
    /** Track or block a game found in an import preview, before importing anything. */
    decideNew(gameId: number, name: string, decision: 'track' | 'block'): Promise<OkResult>;
    blockTournament(tournamentId: number, name: string): Promise<OkResult>;
    unblockTournament(tournamentId: number): Promise<OkResult>;
    blockedTournaments(): Promise<Array<{ id: number; name: string; blockedAt: number | null }>>;
    fetchMissingLogos(): Promise<JobRef>;
    pickFolder(): Promise<string | null>;
    downloadImages(items: Array<{ url: string; filename: string }>, folder: string): Promise<{ success: number; failed: number; errors: string[] }>;
  };
  players: {
    list(query: PlayerQuery): Promise<PlayerPage>;
    profile(discriminator: string): Promise<PlayerProfile | null>;
    update(discriminator: string, patch: PlayerPatch): Promise<PlayerProfile | null>;
    clearOverrides(discriminator: string): Promise<PlayerProfile | null>;
    merge(sourceDiscriminator: string, targetDiscriminator: string): Promise<OkResult>;
    refresh(discriminator: string): Promise<OkResult>;
    refreshMany(scope: 'ranked' | 'stale' | 'all'): Promise<JobRef>;
    setMain(discriminator: string, gameId: number, characterId: number | null): Promise<OkResult>;
  };
  rankings: {
    games(): Promise<RatedGame[]>;
    list(query: RankingQuery): Promise<RankingPage>;
    player(gameId: number, discriminator: string): Promise<PlayerRatingDetail | null>;
    headToHead(gameId: number, a: string, b: string): Promise<HeadToHead>;
    recompute(gameId?: number): Promise<JobRef>;
    status(): Promise<RatingStatus>;
    topByGame(limit?: number, games?: number): Promise<TopPlayersByGame[]>;
    seed(gameId: number, entrants: SeedEntrant[]): Promise<SeedRow[]>;
  };
  backups: {
    list(): Promise<BackupInfo[]>;
    create(): Promise<BackupInfo>;
    restore(file: string): Promise<OkResult>;
    exportTo(): Promise<string | null>;
    importFrom(): Promise<OkResult>;
    openFolder(): Promise<void>;
  };
  maintenance: {
    reimportAll(): Promise<JobRef>;
    compact(): Promise<OkResult>;
    remapPlaceholderEvents(): Promise<OkResult>;
  };
}

/** Events the main process pushes to the renderer. */
export interface AfgcEvents {
  'jobs:update': Job[];
  'data:changed': { scope: Array<'tournaments' | 'players' | 'games' | 'rankings' | 'circuits' | 'settings' | 'all'> };
  progress: { type: string; message: string; current?: number; total?: number };
}

/** What the preload script exposes as window.afgc. */
export interface AfgcBridge {
  invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T>;
  on<K extends keyof AfgcEvents>(channel: K, listener: (payload: AfgcEvents[K]) => void): () => void;
}
