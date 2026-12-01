// src/main/services/side-tournaments.ts
//
// Side tournaments: a separate start.gg tournament that holds a major's side events
// ("sides-battle-coliseum-2026", "Side Events @ CEO 2026"). Linked to the main
// tournament with tournaments.parent_id, it shows and acts as part of it.
import { db } from '../db/database';

const SIDE_WORDS = /\b(community (?:tournaments?|events?|brackets?|tourneys?)|side ?events?|side ?tournaments?|side ?tourneys?|side ?brackets?|sides?|extras?)\b/i;

/** "Battle Coliseum 2026" → "battle coliseum 2026" (letters and digits only). */
export function normName(s: string): string {
  return String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * The main tournament's name hidden in a side tournament's name or slug
 * ("sides-battle-coliseum-2026" → "battle coliseum 2026"), or null when it doesn't look like one.
 */
export function sideBaseNames(name: string, slug?: string | null): string[] {
  const out: string[] = [];
  for (const raw of [name, String(slug || '').replace(/^tournament\//, '').replace(/-/g, ' ')]) {
    if (!raw || !SIDE_WORDS.test(raw)) continue;
    const base = normName(raw.replace(SIDE_WORDS, ' ').replace(/[@|:]/g, ' ').replace(/\b(at|for|of|the)\b/gi, ' '));
    if (base && !out.includes(base)) out.push(base);
  }
  return out;
}

const WINDOW = 14 * 86400;

/** Best main tournament for a side tournament: same name without the side words, within two weeks. */
export async function findMainTournament(id: number): Promise<{ id: number; name: string } | null> {
  const t = await db.get<{ name: string; slug: string | null; start_at: number | null }>(
    `SELECT name, slug, start_at FROM tournaments WHERE tournament_id = ?`,
    [id]
  );
  if (!t) return null;
  const bases = sideBaseNames(t.name, t.slug);
  if (!bases.length) return null;
  const near = await db.all<{ tournament_id: number; name: string; slug: string | null }>(
    `SELECT tournament_id, name, slug FROM tournaments
     WHERE tournament_id <> ? AND parent_id IS NULL AND COALESCE(is_custom, 0) = 0
       AND (? IS NULL OR start_at IS NULL OR ABS(start_at - ?) <= ?)`,
    [id, t.start_at, t.start_at, WINDOW]
  );
  for (const n of near) {
    const names = [normName(n.name), normName(String(n.slug || '').replace(/^tournament\//, '').replace(/-/g, ' '))];
    if (bases.some((b) => names.includes(b))) return { id: n.tournament_id, name: n.name };
  }
  return null;
}

/** Links a side tournament to its main one when it isn't linked yet and a match is found. */
export async function autoLinkSideTournament(id: number): Promise<{ id: number; name: string } | null> {
  const row = await db.get<{ parent_id: number | null; unlinked: number | null }>(
    `SELECT parent_id, COALESCE(parent_unlinked, 0) AS unlinked FROM tournaments WHERE tournament_id = ?`,
    [id]
  );
  if (!row || row.parent_id || row.unlinked) return null; // already linked, or you unlinked it on purpose
  const main = await findMainTournament(id);
  if (main) await db.run(`UPDATE tournaments SET parent_id = ? WHERE tournament_id = ?`, [main.id, id]);
  return main;
}

/** True when a tournament's name or link says it holds side events. */
export function looksLikeSide(name: string, slug?: string | null): boolean {
  return sideBaseNames(name, slug).length > 0;
}

/** The tournament plus its side tournaments. */
export async function familyIds(id: number): Promise<number[]> {
  const kids = await db.all<{ tournament_id: number }>(`SELECT tournament_id FROM tournaments WHERE parent_id = ?`, [id]);
  return [id, ...kids.map((k) => k.tournament_id)];
}
