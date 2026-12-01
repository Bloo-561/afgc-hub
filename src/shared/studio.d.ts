// src/shared/studio.d.ts
//
// Graphics studio: Top 8 Matchups, Top 8 Results and Leaderboards drawn by the
// app, in themes (AFGC, GBVS World Tour, Arc World Tour, AWT Tokon, EVO, and
// the three looks from your own tour graphics).

export type StudioThemeId = 'afgc' | 'gbvs' | 'gbvsbars' | 'awt' | 'awtrank' | 'tokon' | 'tokonpaper' | 'evo' | 'probend';
export type StudioKind = 'matchups' | 'results' | 'champion' | 'leaderboard';
/** Leaderboard layouts. '' = the theme's own. */
export type StudioLayout = '' | 'cards' | 'rankings' | 'combined' | 'slots' | 'regions' | 'bending' | 'finalists' | 'usage' | 'race';
export type StudioTour = '' | 'gbvs' | 'awt' | 'tokon' | 'probend';

/** One Top 8 player as the graphics draw them. */
export interface StudioPlayer {
  name: string;
  sponsor?: string;
  social?: string;
  country?: string;
  /** Main character (same as characters[0]). */
  character?: string;
  /** Up to 4 characters in order, first = main (Tokon teams, secondaries). */
  characters?: string[];
  placement?: string;
  points?: number;
}

/** A Top 8 player in the editor (saved per event). */
export interface StudioTop8Player extends StudioPlayer {
  /** start.gg player id; '' for someone typed in by hand. */
  discriminator: string;
  characters: string[];
}

export interface StudioTop8 {
  eventId: number;
  mode: 'matchups' | 'results';
  /** Where the players came from. */
  source: 'saved' | 'bracket' | 'seeding' | 'standings' | 'empty';
  message: string;
  /** 8 players: bracket order for matchups (WS1 P1/P2, WS2, LR1A, LR1B), 1st→7th for results. */
  players: StudioTop8Player[];
  gameId: number | null;
  gameName: string;
  /** Players in the chosen bracket, to swap someone in. */
  entrants: Array<{ discriminator: string; gamertag: string }>;
  /** start.gg's Top 8 (discriminators), listed first in each slot's player list. */
  topOptions?: string[];
  /** Tour points per placement ("1st" → 400) on the tour this event counts for. */
  pointsTable?: Record<string, number>;
}

/** One character of a game, for the picker (icon = the face, as a picture). */
export interface StudioRosterEntry {
  /** What gets saved: "Aang", or "Aang (2)" for another picture of Aang. */
  name: string;
  /** What the app shows: "Aang", "Aang · background", "Beatrix · costume 2". */
  label?: string;
  icon: string;
  hasArt: boolean;
}

/** Per-event choices, remembered between visits. */
export interface StudioPrefs {
  theme: StudioThemeId | '';
  /** Replaces the theme's accent colour, e.g. "#ff3355". '' = theme colour. */
  accent: string;
  /** A picture behind everything (absolute path), '' = theme background. */
  background: string;
  /** How strongly the picture shows, 0–1. */
  backgroundOpacity: number;
  /** Colour the graphic from the picture (the theme still sets fonts and shapes). */
  matchBackground?: boolean;
  /** Character art in black and white. */
  bwArt?: boolean;
  /** Top 8: leave the "128 ENTRANTS" count off the graphic. */
  hideEntrants?: boolean;
  /** Top 8: leave the date off the graphic. */
  hideDate?: boolean;
  /** Leaderboards: leave the hashtag off the graphic. */
  hideHashtag?: boolean;
  /** Character usage chart: count each player's first character only. */
  usageMains?: boolean;
  /** Character usage chart: also list the characters nobody uses (0). */
  usageZeros?: boolean;
  /** Champion graphic style: '' (panel), split, poster, banner, marquee. */
  championStyle?: string;
  /** Top 8 Results style: '' (standard) or podium. */
  resultsStyle?: string;
  /** Replaces the big title ("TOP 8 MATCHUPS"). */
  title: string;
  /** Leaderboards: a line of your own above the footer ("The ARCREVO Qiddiya spot goes to 11th on points"). */
  note?: string;
  /** Leaderboards: page layout ('' = the theme's). */
  layout?: StudioLayout;
  /** Character art tweaks per part of the graphic ("champion", "rows", "players"…), on top of each character's face. */
  art?: Record<string, StudioArtTweak>;
  /** Nothing saved for this event or circuit yet (your default look is used). Not saved. */
  fresh?: boolean;
}

/** Zoom (1 = as framed), and moves in box widths / heights (+ = right / down). */
export interface StudioArtTweak {
  zoom?: number;
  dx?: number;
  dy?: number;
}

/** A saved look for a graphic: theme, colours, background, title and art tweaks. */
export interface StudioLook {
  name: string;
  prefs: Partial<StudioPrefs>;
  /** Used for events (or circuits) you haven't styled yet. */
  default?: boolean;
  updated: number;
}

/** What the app knows about the event (logos are data: URLs). */
export interface StudioContext {
  tournament: string;
  game: string;
  /** "GGST", "GBVSR"… */
  gameShort: string;
  date: string;
  entrants: number;
  /** The tour this event counts for, picked from your circuits. */
  tour: StudioTour;
  /** Tier on the tour ("Platinum", "5 Star"…). */
  tier: string;
  isEvo: boolean;
  suggestedTheme: StudioThemeId;
  tournamentLogo: string;
  gameLogo: string;
  tourLogo: string;
  afgcLogo: string;
  /** Logos that are white (the light themes draw them in ink). */
  logoLight: { tournament: boolean; game: boolean; tour: boolean };
  texture: string;
  prefs: StudioPrefs;
}

export interface StudioAssetRequest {
  key: string;
  kind: 'character' | 'flag' | 'file';
  game?: string;
  character?: string;
  /** Character frame folder ("framed 400x232"); empty = full art. */
  frame?: string;
  country?: string;
  path?: string;
  /** Smaller art (leaderboard rows). */
  small?: boolean;
  /** Box sizes ("436x218") to look for your crops in "framed WxH" folders. */
  crops?: string[];
}

/** A picture for the studio; character art carries where the face is. */
export interface StudioArt {
  url: string;
  /** Face box as fractions of the picture: x, y, width, height. */
  face?: [number, number, number, number];
  /** Hand-tuned nudges (in crop widths/heights) and zoom, for every frame and per frame size. */
  nudge?: { dx?: number; dy?: number; zoom?: number };
  frames?: Record<string, { dx?: number; dy?: number; zoom?: number }>;
  /** Width / height of the picture. */
  aspect?: number;
  /** Your crops from the game's "framed WxH" folders, each with the box sizes ("436x218") it fills. */
  crops?: Array<{ url: string; sizes: string[] }>;
  /** The picture's key in faces.json ("Tokon/Standing/Storm_Standing.png"), for adjusting it in the preview. */
  rel?: string;
}

export interface StudioExportPage {
  name: string;
  png: string;
  svg: string;
}

/** A leaderboard row for the studio (one circuit). */
export interface StudioLeaderRow {
  discriminator: string;
  rank: number;
  /** "1ST", "T-8TH". */
  rankText: string;
  tied: boolean;
  name: string;
  sponsor: string;
  country: string;
  region: string;
  points: number;
  /** Main character (characters[0]). */
  character: string;
  characters: string[];
  /** 'auto' = already qualified, 'in' = inside the cutoff, '' = outside. */
  status: 'auto' | 'in' | '';
  note: string;
  events: number;
  movement: string;
}

/** A qualifier spot (event winners): filled by a player, or still open. */
export interface StudioSlot {
  slot: number;
  filled: boolean;
  player: StudioLeaderRow | null;
  /** The event that gives the spot ("EVO FRANCE 2026"), or the pad event. */
  event: string;
  /** Event logo as a data: URL ('' = none found). */
  eventLogo: string;
  /** The logo is white (drawn in ink on light themes). */
  eventLogoLight: boolean;
  tier: string;
  /** "1st" for filled spots. */
  placement: string;
  /** "Winner of TGU 2026", "Top 2 at …", "Last Chance Qualifier". */
  placeholder: string;
}

/** World rankings for one game, ready for the rankings graphic. */
export interface StudioRankings {
  gameId: number;
  game: string;
  abbr: string;
  /** '' = the world list, else a region's. */
  region: string;
  rows: StudioLeaderRow[];
  /** Places moved since last month's list, by discriminator: a number (+ up, − down), 'new', or absent = no change. World list only. */
  moves: Record<string, number | 'new'>;
  /** Regions with ranked players, for the list picker. */
  regions: string[];
  /** "NOVEMBER 2026". */
  month: string;
  updated: string;
  ranked: number;
  suggestedTheme: StudioThemeId;
  gameLogo: string;
  afgcLogo: string;
  logoLight: { game: boolean; tour: boolean };
  texture: string;
  prefs: StudioPrefs;
}

/** Graphics → Qualifier preview: an upcoming tour event, its top entrants by world rating, and the spots left. */
export interface StudioPreview {
  board: StudioLeaderboard;
  /** Tour events still to come. */
  events: Array<{ eventId: number; name: string; startAt: number; tier: string; link: string; custom: boolean }>;
  eventId: number | null;
  eventName: string;
  startAt: number;
  place: string;
  /** The start.gg event link the entrants were read from ('' = none yet). */
  link: string;
  entrants: number;
  /** Entrants not qualified yet, best world rating first (points = world rank, 0 = unranked). */
  contenders: StudioLeaderRow[];
  /** Already-qualified players who entered anyway. */
  qualifiedHere: string[];
  /** Direct spots this event gives. */
  spotsHere: number;
  spotsLeft: number;
  spotsTotal: number;
  /** Why there are no entrants, when there aren't. */
  message: string;
}

/** What the latest event changed on a tour (for the race graphic and the posts). */
export interface StudioPulse {
  last: { name: string; startAt: number; tier: string } | null;
  next: { name: string; startAt: number; tier: string } | null;
  eventsLeft: number;
  /** Points of the last player in on points today (0 = none). */
  line: number;
  /** Everyone whose points or spot changed at the latest event. */
  movers: Array<{ discriminator: string; name: string; before: number; now: number; rankBefore: number; rankNow: number; note: 'direct' | 'in' | 'out' | ''; placement: number }>;
  /** Players who held a spot before it and don't now. */
  dropped: string[];
}

export interface StudioLeaderboard {
  circuitId: number;
  pulse?: StudioPulse | null;
  circuit: string;
  game: string;
  gameId: number | null;
  tour: StudioTour;
  suggestedTheme: StudioThemeId;
  /** Places that qualify from the standings (after auto qualifiers). */
  cutoff: number;
  updated: string;
  hashtag: string;
  rows: StudioLeaderRow[];
  autoQualifiers: StudioLeaderRow[];
  /** Qualifier spots by event (empty when winners stay in the standings). */
  slots: StudioSlot[];
  /** "ARC WORLD TOUR FINALS": what qualifying gets you. */
  finals: string;
  tourLogo: string;
  gameLogo: string;
  afgcLogo: string;
  logoLight: { game: boolean; tour: boolean };
  texture: string;
  prefs: StudioPrefs;
}
