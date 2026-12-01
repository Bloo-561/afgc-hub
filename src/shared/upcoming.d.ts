// src/shared/upcoming.d.ts
//
// Upcoming Event graphic: what the editor keeps for one tournament.
// Types only — this file produces no JavaScript.

/** Where an event shows up on the graphic. */
/** Main game, side game (community and team brackets go here too), or hidden. */
export type UpcomingRole = 'main' | 'side' | 'hidden';
export type UpcomingTour = '' | 'awt' | 'gbvs' | 'other';
/** anime = a game you track; other = blocked; unknown = not reviewed on the Games page yet. */
export type UpcomingScope = 'anime' | 'other' | 'unknown';

export type UpcomingScheduleStyle = 'timeline' | 'list' | 'grid' | 'cards' | 'vertical';

export interface UpcomingEvent {
  /** start.gg event id as text, or "custom-<n>" for one you added by hand. */
  key: string;
  eventId: number | null;
  /** Tournament slug the event came from (main tournament or an extra link). */
  source: string;
  name: string;
  gameId: number | null;
  gameName: string;
  scope: UpcomingScope;
  teams: boolean;
  entrants: number;
  startAt: number | null;
  role: UpcomingRole;
  /** The role the app gives it when it's on the graphic ("Show on graphic", or once you track the game). */
  autoRole?: UpcomingRole;
  order: number;
  /** Full name for cards and tiles. */
  label: string;
  /** Short name for the schedule and chips. */
  short: string;
  /** Logo file (absolute path) or ''. */
  logo: string;
  tour: UpcomingTour;
  /** e.g. "ARC WORLD TOUR · PLATINUM EVENT". */
  tourText: string;
  /** e.g. "WINNER QUALIFIES FOR THE ARC WORLD TOUR FINALS". */
  stake: string;
  /** e.g. "SATURDAY HEADLINER". */
  tag: string;
  /** Featured character (name from the game's roster) for the art on the schedule. */
  featured?: string;
  /** The default featured character was already picked for this game (so it isn't picked again). */
  featuredAuto?: boolean;
  /** Why the default was picked, e.g. "Daru won Astral Finish 2025 with them". */
  featuredNote?: string;
  /** The game's schedule colour (#rrggbb); '' or missing = taken from its logo. */
  color?: string;
  /** Featured art on the schedule: zoom (1 = as framed on the face) and move (in box widths / heights). */
  artZoom?: number;
  artDx?: number;
  artDy?: number;
}

export interface UpcomingChannel {
  key: string;
  /** Short chip text, e.g. "TV2". */
  label: string;
  /** e.g. "twitch.tv/HeadstomperTV2". */
  url: string;
}

/** One stream block, in the venue's local time. */
export interface UpcomingStream {
  id: string;
  /** YYYY-MM-DD (venue local date). */
  day: string;
  /** HH:MM, 24-hour; end may be 24:00. */
  start: string;
  end: string;
  /** UpcomingEvent.key, or '' for a custom title. */
  eventKey: string;
  /** Used when eventKey is empty. */
  title: string;
  phase: string;
  channel: string;
}

export interface UpcomingState {
  version: 1;
  slug: string;
  /** Extra start.gg tournaments (side events, community brackets). */
  sources: string[];
  tournamentId: number;
  name: string;
  title: string;
  kicker: string;
  startAt: number;
  endAt: number;
  timezone: string;
  city: string;
  state: string;
  countryCode: string;
  countryName: string;
  online: boolean;
  /** Display text; '' = automatic. */
  dates: string;
  place: string;
  logo: string;
  footerLink: string;
  footerRight: string;
  /** Unix seconds when entrant counts were read. */
  entrantsAsOf: number;
  showEntrants: boolean;
  registration: { show: boolean; closesAt: number | null; closesText: string; lines: string[] };
  /** Heading over the main games (default MAIN GAMES). */
  mainTitle?: string;
  /** Heading over the side games (default SIDE GAMES). */
  sideTitle?: string;
  teamTitle: string;
  communityTitle: string;
  /** Extra community chips, comma separated (games not on start.gg yet). */
  communityExtra: string;
  communityNote: string;
  channels: UpcomingChannel[];
  schedule: UpcomingStream[];
  /** IANA time zones shown next to the venue's own. */
  zones: string[];
  scheduleNote: string;
  /**
   * timeline: lanes per stream, with a game key (default)
   * list:     a table row per block
   * grid:     a column per game, hours going down (own page)
   * cards:    a card per game with its streams (own page)
   * vertical: one 1080×1350 page per day, streams as columns
   */
  scheduleStyle?: UpcomingScheduleStyle;
  /** Where the stream schedule goes (timeline and table looks): beside the games on the first image when it fits (auto), always beside, or always on its own image. */
  schedulePlace?: 'auto' | 'beside' | 'page';
  /** Featured character art on the schedule (default on). */
  scheduleArt?: boolean;
  /** Featured art: black and white (default), colour, or black and white with Top 8 in colour. */
  artStyle?: 'bw' | 'color' | 'mixed';
  /** Your background picture (absolute path), '' = the AFGC navy. */
  background?: string;
  /** How strongly the picture shows, 0–1. */
  backgroundOpacity?: number;
  /** Colour the graphic from the picture. */
  matchBackground?: boolean;
  /** Timeline: the same hour width on every day (default), or every day stretched across the panel. */
  timelineFill?: 'stretch' | 'hours';
  /** How schedule blocks tell games apart: a colour per game (default), the game's logo, both, or nothing. */
  blockMark?: 'color' | 'fill' | 'logo' | 'both' | 'none';
  events: UpcomingEvent[];
  savedAt: number;
}

export interface UpcomingRecent {
  slug: string;
  title: string;
  startAt: number;
  savedAt: number;
}

/** Pictures the graphic needs that don't depend on the tournament. */
export interface UpcomingStatics {
  afgcLogo: string;
  awtLogo: string;
  /** Stream platform logos from Assets\\platform logos (Twitch.png, YouTube.png, Kick.png). */
  platformLogos?: Partial<Record<'twitch' | 'youtube' | 'kick', string>>;
  gbvsLogo: string;
  /** Every other tour's logo (Circuits → the tour's logo), by the tour's name in capitals. */
  tourLogos?: Record<string, string>;
  texture: string;
  /** Flag file name → data URL (time zone flags and the venue's flag). */
  flags: Record<string, string>;
  venueFlag: string;
  /** @font-face rules with embedded fonts, for the PNG render. */
  fontsCss: string;
  gameLogos: Array<{ path: string; name: string }>;
  exportsFolder: string;
}

export interface UpcomingExportPage {
  name: string;
  png: string;
  svg: string;
}

/** The "This Weekend" graphic: several tournaments on one page. */
export interface WeekendSettings {
  title: string;
  kicker: string;
  /** Heading over the smaller tournaments. */
  minorTitle: string;
  footerLink: string;
  footerRight: string;
  /** Tournaments by start.gg slug, in order; featured = big card, minor = smaller card. */
  items: Array<{
    slug: string;
    tier: 'featured' | 'minor';
    /** Leave the entrant count off this card. */
    hideEntrants?: boolean;
    /** Hashtag on this card; undefined = the tournament's own (from start.gg / its Upcoming Event), '' = none. */
    hashtag?: string;
    /** Leave the pro tour line off this card. */
    hideTour?: boolean;
  }>;
  background?: string;
  backgroundOpacity?: number;
  matchBackground?: boolean;
}
