// src/main/services/blocklist.ts
//
// The block list: start.gg games and tournaments you never want imported. Only the ID and
// name are kept here; nothing else about them stays in the database.
import { db } from '../db/database';

/** 'event': an event you deleted, so imports and organizer follows don't bring it back. */
export type BlockKind = 'game' | 'tournament' | 'event';

export interface BlockedItem {
  id: number;
  name: string;
  blockedAt: number | null;
}

export async function blockedMap(kind: BlockKind): Promise<Map<number, BlockedItem>> {
  const rows = await db
    .all<BlockedItem>(`SELECT startgg_id AS id, name, blocked_at AS blockedAt FROM blocklist WHERE kind = ?`, [kind])
    .catch(() => [] as BlockedItem[]);
  return new Map(rows.map((r) => [Number(r.id), r]));
}

export async function listBlocked(kind: BlockKind): Promise<BlockedItem[]> {
  return db.all<BlockedItem>(
    `SELECT startgg_id AS id, name, blocked_at AS blockedAt FROM blocklist WHERE kind = ? ORDER BY name COLLATE NOCASE`,
    [kind]
  );
}

export async function isBlocked(kind: BlockKind, id: number): Promise<boolean> {
  return !!(await db.get(`SELECT 1 FROM blocklist WHERE kind = ? AND startgg_id = ?`, [kind, Number(id)]).catch(() => undefined));
}

export async function addToBlockList(kind: BlockKind, items: Array<{ id: number; name: string }>): Promise<void> {
  const at = Math.floor(Date.now() / 1000);
  for (const it of items) {
    await db.run(
      `INSERT INTO blocklist (kind, startgg_id, name, blocked_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(kind, startgg_id) DO UPDATE SET name = COALESCE(NULLIF(excluded.name, ''), blocklist.name)`,
      [kind, Number(it.id), it.name || '', at]
    );
  }
}

export async function removeFromBlockList(kind: BlockKind, ids: number[]): Promise<number> {
  if (!ids.length) return 0;
  const r = await db.run(`DELETE FROM blocklist WHERE kind = ? AND startgg_id IN (${ids.map(() => '?').join(',')})`, [kind, ...ids.map(Number)]);
  return r.changes;
}
