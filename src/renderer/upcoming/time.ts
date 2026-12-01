// src/renderer/upcoming/time.ts
//
// Time zone maths for the Upcoming Event graphic, with only the browser's
// Intl (no libraries). Handles daylight saving: offsets are looked up for
// the actual date of each stream block.

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(zone: string): Intl.DateTimeFormat {
  let f = fmtCache.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
    });
    fmtCache.set(zone, f);
  }
  return f;
}

export interface ZonedParts {
  y: number;
  m: number;
  d: number;
  h: number;
  mi: number;
  /** YYYY-MM-DD in that zone. */
  date: string;
  weekday: string;
}

export function partsIn(zone: string, utcMs: number): ZonedParts {
  const p: Record<string, string> = {};
  for (const x of fmt(zone).formatToParts(new Date(utcMs))) p[x.type] = x.value;
  const y = +p.year, m = +p.month, d = +p.day, h = +p.hour % 24, mi = +p.minute;
  return { y, m, d, h, mi, date: `${p.year}-${p.month}-${p.day}`, weekday: (p.weekday || '').toUpperCase() };
}

/** Minutes the zone is ahead of UTC at that moment. */
export function offsetMinutes(zone: string, utcMs: number): number {
  const p = partsIn(zone, utcMs);
  const sec = new Date(utcMs).getUTCSeconds();
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, sec);
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60000);
}

/** A wall-clock time in a zone → UTC milliseconds. "24:00" means midnight at the end of the day. */
export function zonedToUtc(day: string, hhmm: string, zone: string): number {
  const [y, m, d] = (day || '').split('-').map(Number);
  const [hs = '0', ms = '0'] = (hhmm || '0:0').split(':');
  const h = Math.min(48, Math.max(0, Number(hs) || 0));
  const mi = Math.min(59, Math.max(0, Number(ms) || 0));
  const guess = Date.UTC(y || 1970, (m || 1) - 1, d || 1, h, mi);
  if (!Number.isFinite(guess)) return NaN;
  let utc = guess - offsetMinutes(zone, guess) * 60000;
  const second = offsetMinutes(zone, utc);
  if (guess - second * 60000 !== utc) utc = guess - second * 60000;
  return utc;
}

export function validZone(zone: string): boolean {
  try {
    fmt(zone).format(new Date());
    return true;
  } catch {
    return false;
  }
}

/** "2026-11-07"-style date that really exists. */
export function validDay(day: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || '');
  return !!m && Number.isFinite(Date.UTC(+m[1], +m[2] - 1, +m[3]));
}

/** Day number for comparing dates ("2026-11-08" − "2026-11-07" = 1). */
export function dayNumber(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

/** The venue's local dates from start to end (inclusive). */
export function localDays(zone: string, startSec: number, endSec: number): string[] {
  if (!startSec) return [];
  const a = partsIn(zone, startSec * 1000).date;
  const b = partsIn(zone, Math.max(startSec, endSec || startSec) * 1000).date;
  const out: string[] = [];
  for (let n = dayNumber(a); n <= dayNumber(b) && out.length < 10; n++) {
    const dt = new Date(n * 86400000);
    out.push(`${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`);
  }
  return out;
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const WEEKDAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];

export function dayTitle(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${WEEKDAYS[wd]} · ${MONTHS[m - 1]} ${d}`;
}

export function weekdayShort(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()].slice(0, 3);
}

/** "NOV 6–8, 2026", "JAN 30 – FEB 1, 2027", "DEC 30, 2026 – JAN 2, 2027". */
export function dateRange(zone: string, startSec: number, endSec: number): string {
  if (!startSec) return '';
  const a = partsIn(zone, startSec * 1000);
  const b = partsIn(zone, Math.max(startSec, endSec || startSec) * 1000);
  if (a.date === b.date) return `${MONTHS[a.m - 1]} ${a.d}, ${a.y}`;
  if (a.y !== b.y) return `${MONTHS[a.m - 1]} ${a.d}, ${a.y} – ${MONTHS[b.m - 1]} ${b.d}, ${b.y}`;
  if (a.m !== b.m) return `${MONTHS[a.m - 1]} ${a.d} – ${MONTHS[b.m - 1]} ${b.d}, ${a.y}`;
  return `${MONTHS[a.m - 1]} ${a.d}–${b.d}, ${a.y}`;
}

/* ───────────── zones shown on the graphic ───────────── */

export interface ZoneInfo {
  zone: string;
  /** Column heading, e.g. "EASTERN". */
  label: string;
  /** Short name; may depend on the date (CET / CEST). */
  abbr: (utcMs: number) => string;
  flags: string[];
  h12: boolean;
}

const usAbbr = (a: string) => () => a;
const euAbbr = (zone: string) => (ms: number) => {
  const o = offsetMinutes(zone, ms) / 60;
  return o === 0 ? (zone === 'Europe/London' ? 'GMT' : 'WET') : o === 1 ? (zone === 'Europe/London' ? 'BST' : 'CET') : o === 2 ? 'CEST' : `UTC+${o}`;
};
const utcAbbr = (zone: string) => (ms: number) => {
  const o = offsetMinutes(zone, ms) / 60;
  return `UTC${o >= 0 ? '+' : '−'}${Math.abs(o)}`;
};

export const ZONE_CHOICES: ZoneInfo[] = [
  { zone: 'America/Los_Angeles', label: 'PACIFIC', abbr: usAbbr('PT'), flags: ['United-States.png'], h12: true },
  { zone: 'America/Denver', label: 'MOUNTAIN', abbr: usAbbr('MT'), flags: ['United-States.png'], h12: true },
  { zone: 'America/Chicago', label: 'CENTRAL', abbr: usAbbr('CT'), flags: ['United-States.png'], h12: true },
  { zone: 'America/New_York', label: 'EASTERN', abbr: usAbbr('ET'), flags: ['United-States.png'], h12: true },
  { zone: 'America/Mexico_City', label: 'MEXICO', abbr: usAbbr('CDMX'), flags: ['Mexico.png'], h12: true },
  { zone: 'America/Sao_Paulo', label: 'BRAZIL', abbr: usAbbr('BRT'), flags: ['Brazil.png'], h12: false },
  { zone: 'Europe/London', label: 'UK', abbr: euAbbr('Europe/London'), flags: ['United-Kingdom.png'], h12: false },
  { zone: 'Europe/Paris', label: 'C. EUROPE', abbr: euAbbr('Europe/Paris'), flags: ['European-Union.png'], h12: false },
  { zone: 'Asia/Tokyo', label: 'JPN / KOR', abbr: usAbbr('JST'), flags: ['Japan.png', 'South-Korea.png'], h12: false },
  { zone: 'UTC', label: 'UTC', abbr: usAbbr('UTC'), flags: [], h12: false },
  { zone: 'Australia/Sydney', label: 'SYDNEY', abbr: (ms) => (offsetMinutes('Australia/Sydney', ms) === 660 ? 'AEDT' : 'AEST'), flags: ['Australia.png'], h12: false },
];

/** Info for any zone (the venue's own may not be in the list). */
export function zoneInfo(zone: string): ZoneInfo {
  const hit = ZONE_CHOICES.find((z) => z.zone === zone);
  if (hit) return hit;
  if (/^America\/(New_York|Detroit|Toronto|Montreal|Indiana)/.test(zone)) return { ...ZONE_CHOICES[3], zone };
  if (/^America\/(Chicago|Winnipeg)/.test(zone)) return { ...ZONE_CHOICES[2], zone };
  if (/^America\/(Denver|Phoenix|Edmonton|Boise)/.test(zone)) return { ...ZONE_CHOICES[1], zone };
  if (/^America\/(Los_Angeles|Vancouver|Tijuana)/.test(zone)) return { ...ZONE_CHOICES[0], zone };
  if (zone === 'Etc/UTC' || zone === 'Etc/GMT' || zone === 'GMT') return { ...ZONE_CHOICES.find((z) => z.zone === 'UTC')!, zone };
  if (/^Europe\//.test(zone)) return { zone, label: 'LOCAL', abbr: euAbbr(zone), flags: [], h12: false };
  if (/^Asia\/(Tokyo|Seoul)/.test(zone)) return { zone, label: zone === 'Asia/Seoul' ? 'KOREA' : 'JAPAN', abbr: usAbbr(zone === 'Asia/Seoul' ? 'KST' : 'JST'), flags: [], h12: false };
  return { zone, label: 'LOCAL', abbr: utcAbbr(zone), flags: [], h12: false };
}

function clock12(h: number, mi: number): { t: string; ap: string } {
  const hh = h % 12 || 12;
  return { t: mi ? `${hh}:${String(mi).padStart(2, '0')}` : `${hh}`, ap: h < 12 ? 'AM' : 'PM' };
}

/** "3–7 AM", "10 AM–2 PM", "17:00–21:00" plus a "+1"/"−1" day marker against the venue's date. */
export function formatSpan(day: string, start: string, end: string, venue: string, zone: ZoneInfo): { text: string; marker: string } {
  if (!validDay(day)) return { text: '', marker: '' };
  const a = zonedToUtc(day, start, venue);
  if (!Number.isFinite(a)) return { text: '', marker: '' };
  let b = zonedToUtc(day, end || start, venue);
  if (b < a) b += 86400000; // "22:00–01:00" runs past midnight
  const pa = partsIn(zone.zone, a);
  const pb = partsIn(zone.zone, b);
  const base = dayNumber(day);
  const sShift = dayNumber(pa.date) - base;
  let eShift = dayNumber(pb.date) - base;
  if (pb.h === 0 && pb.mi === 0 && eShift > sShift) eShift--; // ending at midnight stays on the same day
  const shift = sShift !== 0 ? sShift : eShift;
  const marker = shift > 0 ? `+${shift}` : shift < 0 ? `−${-shift}` : '';
  if (!zone.h12) {
    const f = (p: ZonedParts) => `${String(p.h).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}`;
    return { text: end ? `${f(pa)}–${f(pb)}` : f(pa), marker };
  }
  const x = clock12(pa.h, pa.mi);
  if (!end) return { text: `${x.t} ${x.ap}`, marker };
  const y = clock12(pb.h, pb.mi);
  return { text: x.ap === y.ap ? `${x.t}–${y.t} ${y.ap}` : `${x.t} ${x.ap}–${y.t} ${y.ap}`, marker };
}
