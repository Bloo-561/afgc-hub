// src/main/services/deadlines.service.ts
//
// Home → "Registration deadlines": tour events still to come, when their registration closes
// (start.gg, re-read every 12 hours) and a price increase or closing date you typed yourself
// (start.gg doesn't publish price changes).
import { db } from '../db/database';
import { startgg } from './import.service';

export interface Deadline {
  tournamentId: number;
  name: string;
  startAt: number;
  url: string;
  timezone: string | null;
  /** The tour events there: "Arc World Tour 2026/2027 · Gold (GGST)". */
  tours: Array<{ circuit: string; tier: string; game: string }>;
  /** When registration closes (yours if you typed one, else start.gg's). */
  closesAt: number | null;
  closesFrom: 'you' | 'startgg' | '';
  /** start.gg's "registration is open" (null = unknown). */
  open: boolean | null;
  /** A price increase you typed. */
  priceAt: number | null;
  priceText: string;
  /** No start.gg page (a placeholder or custom event). */
  custom: boolean;
}

const HOUR = 3600;
const DAY = 86400;
const TTL = 12 * HOUR;
const Q = `query Reg($slug: String) { tournament(slug: $slug) { id registrationClosesAt isRegistrationOpen } }`;

async function readJson<T>(key: string): Promise<T | null> {
  const row = await db.get<{ value: string }>('SELECT value FROM config WHERE key = ?', [key]).catch(() => undefined);
  if (!row?.value) return null;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return null;
  }
}
const writeJson = (key: string, value: unknown) => db.run('INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)', [key, JSON.stringify(value)]);

interface Own {
  closesAt?: number | null;
  priceAt?: number | null;
  priceText?: string;
}
interface Seen {
  closesAt: number | null;
  open: boolean | null;
  at: number;
}

export async function deadlines(refresh = false): Promise<Deadline[]> {
  const now = Math.floor(Date.now() / 1000);
  const rows = await db.all<any>(
    `SELECT t.tournament_id, t.name, t.slug, t.url, t.timezone, COALESCE(t.is_custom, 0) AS is_custom, COALESCE(t.start_at, e.start_at, 0) AS start_at,
            c.name AS circuit, ct.tier_name, g.abbr, g.name AS gname
     FROM circuit_tournaments ct
     JOIN circuits c ON c.id = ct.circuit_id
     JOIN events e ON e.event_id = ct.event_id
     JOIN tournaments t ON t.tournament_id = e.tournament_id
     LEFT JOIN games g ON g.startgg_id = e.game_id
     WHERE COALESCE(t.start_at, e.start_at, 0) > ? AND COALESCE(t.start_at, e.start_at, 0) < ?
       AND NOT EXISTS (SELECT 1 FROM player_results pr WHERE pr.event_id = ct.event_id)
     ORDER BY start_at`,
    [now - DAY, now + 150 * DAY]
  );
  const by = new Map<number, Deadline & { slug: string }>();
  for (const r of rows) {
    let d = by.get(r.tournament_id);
    if (!d) {
      const custom = !!r.is_custom || !r.slug || String(r.slug).startsWith('custom_');
      by.set(r.tournament_id, (d = { tournamentId: r.tournament_id, name: r.name, startAt: r.start_at, url: r.url || '', timezone: r.timezone || null, tours: [], closesAt: null, closesFrom: '', open: null, priceAt: null, priceText: '', custom, slug: custom ? '' : String(r.slug) }));
    }
    if (!d.tours.some((x) => x.circuit === r.circuit && x.game === (r.abbr || r.gname || ''))) d.tours.push({ circuit: r.circuit, tier: r.tier_name || '', game: r.abbr || r.gname || '' });
  }
  const out: Deadline[] = [];
  let client: Awaited<ReturnType<typeof startgg>> | null = null;
  let offline = false;
  for (const d of by.values()) {
    const own = (await readJson<Own>(`deadline.own.${d.tournamentId}`)) || {};
    let seen = d.slug ? await readJson<Seen>(`deadline.sgg.${d.tournamentId}`) : null;
    if (d.slug && !offline && (refresh || !seen || now - seen.at > TTL)) {
      try {
        client ||= await startgg();
        const res = await client.request<any>(Q, { slug: d.slug.replace(/^tournament\//, '') });
        if (res?.tournament) {
          seen = { closesAt: Number(res.tournament.registrationClosesAt) || null, open: typeof res.tournament.isRegistrationOpen === 'boolean' ? res.tournament.isRegistrationOpen : null, at: now };
          await writeJson(`deadline.sgg.${d.tournamentId}`, seen);
        }
      } catch (err) {
        // No token or no connection: show what was read last time, and stop asking this round.
        offline = true;
        console.warn('Deadlines: start.gg not read:', (err as Error)?.message || err);
      }
    }
    const { slug: _slug, ...rest } = d;
    out.push({
      ...rest,
      closesAt: own.closesAt || seen?.closesAt || null,
      closesFrom: own.closesAt ? 'you' : seen?.closesAt ? 'startgg' : '',
      open: seen?.open ?? null,
      priceAt: own.priceAt || null,
      priceText: own.priceText || '',
    });
  }
  return out;
}

/** Your own dates for a tournament: a price increase (with what it says), or a closing date start.gg doesn't have. null clears one. */
export async function setDeadline(tournamentId: number, patch: Own): Promise<void> {
  const key = `deadline.own.${tournamentId}`;
  const cur = (await readJson<Own>(key)) || {};
  await writeJson(key, { ...cur, ...patch });
}
