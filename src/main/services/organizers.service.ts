// src/main/services/organizers.service.ts
//
// Followed organizers: paste any bracket an organizer ran (a TNS weekly, say)
// and every tournament that start.gg account runs is picked up — the past ones
// once, and each new one after it finishes — with only the games you track.
// Optionally only tournaments whose name has certain words ("TNS BlazBlue").
// Events from a follow are marked with its type (Weekly by default), so they
// count less in the world rating and don't put anyone on the world list alone.
// Checked when the app starts and about once a day.
import { db } from '../db/database';
import type { JobContext } from '../jobs';
import { tournamentSlugFrom } from '../startgg/client';
import { importMany, startgg } from './import.service';
import { normName } from './side-tournaments';
import { blockedMap } from './blocklist';

const now = () => Math.floor(Date.now() / 1000);
const HOUR = 3600;

export interface FollowedOrganizer {
  id: number;
  ownerId: number;
  /** The organizer's start.gg name. */
  name: string;
  /** Only tournaments whose name has all these words ('' = every tournament of theirs). */
  nameFilter: string;
  /** Weekly, Monthly or '' (a normal series). */
  type: string;
  sampleSlug: string;
  createdAt: number;
  lastCheckedAt: number | null;
  /** What the last check found. */
  last: FollowCheck | null;
}

export interface FollowCheck {
  found: number;
  imported: string[];
  upcoming: Array<{ name: string; slug: string; startAt: number | null }>;
  at: number;
}

async function ensureTable() {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS followed_organizers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL,
      name TEXT,
      name_filter TEXT DEFAULT '',
      type TEXT DEFAULT 'Weekly',
      sample_slug TEXT,
      created_at INTEGER,
      last_checked_at INTEGER,
      last_result TEXT
    )`);
}

const toFollow = (r: any): FollowedOrganizer => {
  let last: FollowCheck | null = null;
  try {
    last = r.last_result ? JSON.parse(r.last_result) : null;
  } catch {
    last = null;
  }
  return { id: r.id, ownerId: r.owner_id, name: r.name || '', nameFilter: r.name_filter || '', type: r.type ?? 'Weekly', sampleSlug: r.sample_slug || '', createdAt: r.created_at, lastCheckedAt: r.last_checked_at, last };
};

/** "TNS BlazBlue Central Fiction #9 (PC)" → "TNS BlazBlue Central Fiction" (the series, for the name filter). */
export function seriesOf(name: string): string {
  return String(name || '')
    .replace(/#\s*\d+.*$/, '')
    .replace(/\b(?:vol(?:ume)?|ep(?:isode)?|week|wk|season)\.?\s*\d+\b.*$/i, '')
    .replace(/\s+\d+\s*$/, '')
    .replace(/[\s\-–:|]+$/, '')
    .trim();
}

const matchesFilter = (name: string, filter: string) => {
  const words = normName(filter).split(' ').filter(Boolean);
  if (!words.length) return true;
  const n = ` ${normName(name)} `;
  return words.every((w) => n.includes(` ${w} `));
};

/** Looks up who runs a tournament, for the "Follow an organizer" form. */
export async function lookupOrganizer(link: string): Promise<{ ownerId: number; name: string; tournament: string; suggestedFilter: string; slug: string }> {
  const slug = tournamentSlugFrom(link);
  if (!slug) throw new Error('Paste a start.gg tournament link, e.g. start.gg/tournament/<name>.');
  const client = await startgg();
  const t = await client.tournamentOwner(`tournament/${slug}`);
  if (!t) throw new Error('That tournament was not found on start.gg.');
  if (!t.owner?.id) throw new Error('start.gg doesn’t say who runs that tournament.');
  return {
    ownerId: Number(t.owner.id),
    name: t.owner.player?.gamerTag || t.owner.name || t.owner.slug || `Organizer ${t.owner.id}`,
    tournament: t.name,
    suggestedFilter: seriesOf(t.name),
    slug,
  };
}

export async function listFollows(): Promise<FollowedOrganizer[]> {
  await ensureTable();
  return (await db.all<any>(`SELECT * FROM followed_organizers ORDER BY created_at`)).map(toFollow);
}

export async function followOrganizer(link: string, nameFilter: string, type: string): Promise<FollowedOrganizer> {
  await ensureTable();
  const o = await lookupOrganizer(link);
  const existing = await db.get<any>(`SELECT * FROM followed_organizers WHERE owner_id = ? AND COALESCE(name_filter, '') = ?`, [o.ownerId, nameFilter.trim()]);
  if (existing) return toFollow(existing);
  const r = await db.run(`INSERT INTO followed_organizers (owner_id, name, name_filter, type, sample_slug, created_at) VALUES (?, ?, ?, ?, ?, ?)`, [
    o.ownerId,
    o.name,
    nameFilter.trim(),
    type,
    o.slug,
    now(),
  ]);
  return toFollow(await db.get<any>(`SELECT * FROM followed_organizers WHERE id = ?`, [r.lastID]));
}

export async function updateFollow(id: number, patch: { nameFilter?: string; type?: string }): Promise<void> {
  await ensureTable();
  if (patch.nameFilter !== undefined) await db.run(`UPDATE followed_organizers SET name_filter = ? WHERE id = ?`, [patch.nameFilter.trim(), id]);
  if (patch.type !== undefined) await db.run(`UPDATE followed_organizers SET type = ? WHERE id = ?`, [patch.type, id]);
}

export async function unfollow(id: number): Promise<void> {
  await ensureTable();
  await db.run(`DELETE FROM followed_organizers WHERE id = ?`, [id]);
}

/** True when a follow hasn't been checked for ~20 hours (the daily check). */
export async function followsDue(): Promise<boolean> {
  const list = await listFollows();
  return list.some((f) => !f.lastCheckedAt || now() - f.lastCheckedAt > 20 * HOUR);
}

/**
 * Checks followed organizers (all, or one) and imports what's new: tournaments that
 * have finished and aren't fully in your data yet, with only your tracked games.
 */
export async function checkFollows(ctx: JobContext, onlyId?: number): Promise<{ affectedGames: number[] }> {
  const follows = (await listFollows()).filter((f) => onlyId == null || f.id === onlyId);
  if (!follows.length) return { affectedGames: [] };
  const client = await startgg();
  const tracked = await db.all<{ startgg_id: number }>(`SELECT startgg_id FROM games WHERE status = 'active'`);
  const aliases = await db.all<{ a: number; c: number }>(`SELECT alias_startgg_id a, canonical_startgg_id c FROM game_aliases`);
  const ids = tracked.map((g) => g.startgg_id);
  for (const a of aliases) if (ids.includes(a.c) && !ids.includes(a.a)) ids.push(a.a);
  const haveEvents = new Set((await db.all<{ event_id: number }>(`SELECT event_id FROM events`)).map((r) => r.event_id));
  const deleted = await blockedMap('event');
  const affected = new Set<number>();

  for (let fi = 0; fi < follows.length; fi++) {
    const f = follows[fi];
    if (ctx.isCancelled()) break;
    ctx.progress(fi, follows.length, `Checking ${f.name}${f.nameFilter ? ` (${f.nameFilter})` : ''}`);
    const found: any[] = [];
    for (let i = 0; i < ids.length; i += 40) found.push(...(await client.ownerTournaments(f.ownerId, ids.slice(i, i + 40), ctx.signal)));
    const byId = new Map<number, any>();
    for (const t of found) if ((t.events || []).length && matchesFilter(t.name, f.nameFilter)) byId.set(Number(t.id), t);
    const list = [...byId.values()];
    const finished = list.filter((t) => (t.endAt || t.startAt || 0) + 3 * HOUR < now());
    const upcoming = list
      .filter((t) => (t.endAt || t.startAt || 0) + 3 * HOUR >= now())
      .sort((a, b) => (a.startAt || 0) - (b.startAt || 0))
      .map((t) => ({ name: t.name, slug: t.slug, startAt: t.startAt ?? null }));
    // New ones: finished, with an event of your games that isn't in your data yet — not one
    // you deleted, and not a bracket that never started (an unused redemption bracket).
    const todo = finished.filter((t) =>
      (t.events || []).some((e: any) => !haveEvents.has(Number(e.id)) && !deleted.has(Number(e.id)) && e.state !== 'CREATED' && (e.numEntrants ?? 1) > 0)
    );
    ctx.log(`${f.name}: ${list.length} tournaments with your games, ${todo.length} new to import, ${upcoming.length} coming up`);
    const imported: string[] = [];
    if (todo.length) {
      const r = await importMany(
        todo.map((t) => ({ slug: t.slug, eventIds: [] })),
        ctx
      );
      for (const o of r.outcomes) if (o.importedEvents) imported.push(o.tournamentName);
      r.affectedGames.forEach((g) => affected.add(g));
    }
    // The follow's type (Weekly / Monthly) on all of their events in your data, every check, so
    // an import that was stopped halfway still gets it. Liquipedia's type and yours win.
    if (f.type) {
      const tids = list.map((t) => Number(t.id)).filter(Boolean);
      for (let i = 0; i < tids.length; i += 400) {
        const chunk = tids.slice(i, i + 400);
        const res = await db.run(
          `UPDATE events SET lp_tier_type = ?, lp_source = 'guess'
           WHERE tournament_id IN (${chunk.map(() => '?').join(',')}) AND COALESCE(lp_source, '') NOT IN ('auto', 'manual')
             AND COALESCE(lp_tier_type, '') <> ?`,
          [f.type, ...chunk, f.type]
        );
        if ((res as any)?.changes) for (const g of await db.all<{ g: number }>(`SELECT DISTINCT game_id g FROM events WHERE tournament_id IN (${chunk.map(() => '?').join(',')})`, chunk)) affected.add(g.g);
      }
    }
    const summary: FollowCheck = { found: list.length, imported, upcoming: upcoming.slice(0, 5), at: now() };
    await db.run(`UPDATE followed_organizers SET last_checked_at = ?, last_result = ?, name = COALESCE(NULLIF(?, ''), name) WHERE id = ?`, [now(), JSON.stringify(summary), f.name, f.id]);
  }
  ctx.progress(follows.length, follows.length, 'Organizers checked');
  return { affectedGames: [...affected] };
}
