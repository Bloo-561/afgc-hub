// src/main/services/exports.ts
//
// Where saved graphics go, so an event's graphics are all in one place:
//   Exports\Events\2026\11 November\07 Headstomper\GGST - Top 8 Matchups.png
//   Exports\Leaderboards\GBVS World Tour 2026\2026-11-05\Leaderboard.png
import path from 'path';
import { GRAPHICS_ROOT } from './circuit.service';

export const EXPORTS_ROOT = path.join(GRAPHICS_ROOT, 'Exports');
export const EVENTS_EXPORTS = path.join(EXPORTS_ROOT, 'Events');
export const LEADERBOARD_EXPORTS = path.join(EXPORTS_ROOT, 'Leaderboards');

/** Windows-safe file or folder name. */
export const safeFileName = (s: string) =>
  (s || 'Graphic')
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 120) || 'Graphic';

/** YYYY-MM-DD in the event's own time zone (Headstomper starts Nov 6 in Malmö, though it's still Nov 5 in UTC). */
function ymd(ms: number, zone?: string | null): string {
  try {
    if (zone) return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  } catch {
    /* unknown zone */
  }
  return new Date(ms).toISOString().slice(0, 10);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * One folder per event: year, then month, then "day name", so a month shows a handful of events in
 * date order: Events\2026\11 November\06 Headstomper. The year at the end of the event's name is
 * dropped (the folder above already says it).
 */
export function eventFolder(event: string, startAt?: number | null, zone?: string | null): string {
  const day = ymd(startAt ? startAt * 1000 : Date.now(), zone);
  const [y, m, d] = day.split('-');
  const name = safeFileName(event);
  const short = name.replace(/\s*(?:20\d\d|'\d\d)\s*$/, '').trim() || name;
  return path.join(EVENTS_EXPORTS, y, `${m} ${MONTHS[Number(m) - 1] || ''}`.trim(), `${d} ${short}`);
}

/** World rankings graphics: Exports\\Rankings\\<game>\\<date>. */
export function rankingsFolder(game: string): string {
  return path.join(EXPORTS_ROOT, 'Rankings', safeFileName(game), ymd(Date.now()));
}

/** A circuit's leaderboards, one dated folder per save. */
export function leaderboardFolder(circuit: string): string {
  return path.join(LEADERBOARD_EXPORTS, safeFileName(circuit), ymd(Date.now()));
}
