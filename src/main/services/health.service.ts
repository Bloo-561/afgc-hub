// src/main/services/health.service.ts
//
// Health page: gaps in your data that quietly make graphics or rankings worse,
// each with the players / events involved so you can open them and fix them.
// Nothing here changes data; it only looks.
import fs from 'fs';
import { db } from '../db/database';
import { rankingsService } from '../rating/rankings.service';
import { characterArtFolder, characterImageFile, circuitLogoFile } from './circuit.service';
import { tournamentVisible } from './visibility';
import type { HealthCheck, HealthItem, HealthReport } from '../../shared/api';

const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);
const MAX = 60;

const tagSql = (a: string) => `COALESCE(NULLIF(${a}.custom_gamertag, ''), ${a}.gamertag, ${a}.discriminator)`;
const countrySql = (a: string) => `COALESCE(NULLIF(${a}.custom_country, ''), ${a}.country, '')`;
const fmtDate = (t: number | null | undefined) => (t ? new Date(t * 1000).toISOString().slice(0, 10) : '');

async function hasColumn(table: string, col: string) {
  return (await db.all<{ name: string }>(`PRAGMA table_info(${table})`)).some((c) => c.name === col);
}

export async function healthReport(): Promise<HealthReport> {
  const checks: HealthCheck[] = [];
  const t0 = now();

  // Top players of every game (the people who end up on graphics).
  const tops = await rankingsService.topByGame(100, 40);
  const topList: Array<{ d: string; tag: string; country: string; home: string | null; game: string; gameId: number; rank: number }> = [];
  for (const g of tops)
    for (const p of g.players)
      topList.push({ d: p.discriminator, tag: p.gamertag, country: p.country || '', home: p.homeCountry || null, game: g.game.abbr || g.game.name, gameId: g.game.gameId, rank: p.worldRank ?? 999 });

  // 1. No country (blank flags) — top 100s and recent top 8s.
  {
    const recentTop8 = await db.all<any>(
      `SELECT DISTINCT p.discriminator d, ${tagSql('p')} tag, t.name tname, pr.placement, COALESCE(NULLIF(g.abbr, ''), g.name) game, e.game_id gid
       FROM player_results pr JOIN players p ON p.discriminator = pr.discriminator
       JOIN events e ON e.event_id = pr.event_id JOIN tournaments t ON t.tournament_id = e.tournament_id
       JOIN games g ON g.startgg_id = e.game_id AND g.status = 'active'
       WHERE pr.placement <= 8 AND COALESCE(NULLIF(e.start_at, 0), t.start_at) > ? AND ${countrySql('p')} = ''
         AND COALESCE(COALESCE(e.type_override, e.lp_tier_type), '') NOT IN ('Weekly', 'Monthly')
       ORDER BY COALESCE(NULLIF(e.start_at, 0), t.start_at) DESC`,
      [t0 - 120 * DAY]
    );
    const items = new Map<string, HealthItem>();
    for (const p of topList.filter((x) => !x.country).sort((a, b) => a.rank - b.rank))
      if (!items.has(p.d))
        items.set(p.d, { label: p.tag, sub: `#${p.rank} in ${p.game}${p.home ? ` · probably ${p.home} (where they compete)` : ''}`, open: { kind: 'player', id: p.d, gameId: p.gameId } });
    for (const r of recentTop8)
      if (!items.has(r.d)) items.set(r.d, { label: r.tag, sub: `${ordinal(r.placement)} at ${r.tname} (${r.game})`, open: { kind: 'player', id: r.d, gameId: r.gid } });
    checks.push({
      id: 'no-country',
      title: 'Players with no country',
      why: 'Their flag is blank on Top 8 graphics and posts, and they can’t be placed in a region for circuits or the cross-region rating weight. “Get players from Liquipedia” fills many; otherwise set it in the player’s Edit tab.',
      severity: 'high',
      count: items.size,
      items: [...items.values()].slice(0, MAX),
      fix: 'Open the player → Edit → Country',
    });
  }

  // 2. Top players with no character for the game they're ranked in.
  {
    const have = new Set((await db.all<{ k: string }>(`SELECT discriminator || '|' || game_id k FROM player_characters`)).map((r) => r.k));
    const aliases = await db.all<{ a: number; c: number }>(`SELECT alias_startgg_id a, canonical_startgg_id c FROM game_aliases`);
    const alts = new Map<number, number[]>();
    for (const r of aliases) alts.set(r.c, [...(alts.get(r.c) || []), r.a]);
    const missing = topList
      .filter((p) => p.rank <= 32 && ![p.gameId, ...(alts.get(p.gameId) || [])].some((g) => have.has(`${p.d}|${g}`)))
      .sort((a, b) => a.rank - b.rank);
    checks.push({
      id: 'no-character',
      title: 'Top 32 players with no character',
      why: 'Top 8 graphics need to know who they play. Without one you have to pick it every time.',
      severity: 'medium',
      count: missing.length,
      items: missing.slice(0, MAX).map((p) => ({ label: p.tag, sub: `#${p.rank} in ${p.game}`, open: { kind: 'player', id: p.d, gameId: p.gameId } })),
      fix: 'Pick their character once in Graphics → Top 8; it’s saved on the player',
    });
  }

  // 3. Characters people play that have no art in your Assets folder.
  {
    const rows = await db.all<{ game: string; name: string; n: number }>(
      `SELECT g.name game, c.name, COUNT(DISTINCT pc.discriminator) n
       FROM player_characters pc JOIN characters c ON c.id = pc.character_id JOIN games g ON g.startgg_id = pc.game_id AND g.status = 'active'
       GROUP BY g.name, c.name`
    );
    const missing: HealthItem[] = [];
    for (const r of rows) {
      let file = '';
      try {
        file = characterImageFile(r.game, r.name);
      } catch {
        file = '';
      }
      // Games the graphics don't have a folder for at all are left out (nothing to fix per character).
      if (file === '' && hasArtFolder(r.game)) missing.push({ label: r.name, sub: `${r.game} · played by ${r.n}`, open: { kind: 'page', page: 'graphics', params: { section: 'crops' } } });
    }
    missing.sort((a, b) => a.sub.localeCompare(b.sub));
    checks.push({
      id: 'no-art',
      title: 'Characters with no art',
      why: 'Graphics can’t show these characters. The file should be named like full_<Name>_0.png in Assets\\character images\\<game>.',
      severity: 'medium',
      count: missing.length,
      items: missing.slice(0, MAX),
      fix: 'Add the picture to the game’s character images folder',
    });
  }

  // 4. Finished events with no results, and events with no game.
  {
    const noResults = await db.all<any>(
      `SELECT e.event_id, t.tournament_id, t.name tname, e.name ename, COALESCE(NULLIF(e.start_at, 0), t.start_at) date
       FROM events e JOIN tournaments t ON t.tournament_id = e.tournament_id LEFT JOIN games g ON g.startgg_id = e.game_id
       WHERE COALESCE(e.standings_imported, 0) = 0 AND COALESCE(e.is_custom, 0) = 0 AND COALESCE(g.status, 'active') = 'active'
         AND COALESCE(t.end_at, t.start_at, 0) < ? AND COALESCE(e.num_entrants, 1) > 0
       ORDER BY date DESC`,
      [t0 - DAY]
    );
    checks.push({
      id: 'no-results',
      title: 'Finished events with no results',
      why: 'They don’t count in the rankings and can’t make a Top 8. Usually fixed by refreshing; if start.gg has no results, delete the event.',
      severity: 'high',
      count: noResults.length,
      items: noResults.slice(0, MAX).map((r) => ({ label: r.tname, sub: `${r.ename} · ${fmtDate(r.date)}`, open: { kind: 'tournament', id: r.tournament_id } })),
      fix: 'Home → Update results, or the event’s ⋮ → Refresh',
    });
    const noGame = await db.all<any>(
      `SELECT e.event_id, t.tournament_id, t.name tname, e.name ename, COALESCE(NULLIF(e.start_at, 0), t.start_at) date
       FROM events e JOIN tournaments t ON t.tournament_id = e.tournament_id LEFT JOIN games g ON g.startgg_id = e.game_id
       WHERE e.game_id IS NULL OR e.game_id = 0 OR g.status = 'placeholder' ORDER BY date DESC`
    );
    checks.push({
      id: 'no-game',
      title: 'Events with an unknown game',
      why: 'start.gg didn’t say which game they are, so they count toward nothing.',
      severity: 'high',
      count: noGame.length,
      items: noGame.slice(0, MAX).map((r) => ({ label: r.tname, sub: `${r.ename} · ${fmtDate(r.date)}`, open: { kind: 'tournament', id: r.tournament_id } })),
      fix: 'Open the tournament → Choose game',
    });
  }

  // 5. Offline tournaments with no region.
  {
    const rows = await db.all<any>(
      `SELECT t.tournament_id, t.name, t.start_at, t.city, t.country_code FROM tournaments t
       WHERE COALESCE(t.is_online, 0) = 0 AND COALESCE(t.is_custom, 0) = 0
         AND COALESCE(NULLIF(t.region_override, ''), t.region, '') = '' AND ${tournamentVisible('t')}
       ORDER BY t.start_at DESC`
    );
    checks.push({
      id: 'no-region',
      title: 'Offline tournaments with no region',
      why: 'Event tiers use where an event was held (the regional multiplier), and circuits sort events by region.',
      severity: 'low',
      count: rows.length,
      items: rows.slice(0, MAX).map((r) => ({ label: r.name, sub: [fmtDate(r.start_at), r.city, r.country_code].filter(Boolean).join(' · '), open: { kind: 'tournament', id: r.tournament_id } })),
      fix: 'Open the tournament → set its region',
    });
  }

  // 6. Circuits with no logo.
  {
    const rows = await db.all<{ id: number; name: string; logo_file: string | null }>(`SELECT id, name, logo_file FROM circuits`);
    const missing = rows.filter((c) => {
      try {
        const f = circuitLogoFile(c);
        return !f || !fs.existsSync(f);
      } catch {
        return true;
      }
    });
    checks.push({
      id: 'no-logo',
      title: 'Circuits with no logo',
      why: 'Leaderboards and Top 8 graphics for these tours show no tour logo.',
      severity: 'low',
      count: missing.length,
      items: missing.map((c) => ({ label: c.name, sub: 'No logo file', open: { kind: 'page', page: 'circuits', params: {} } })),
      fix: 'Circuits → click the logo tile',
    });
  }

  // 7. Likely duplicate accounts: same tag and country, same game, never at the same event,
  //    and one stopped around when the other started (a new start.gg account).
  {
    const rows = await db.all<any>(
      `SELECT pr.discriminator d, ${tagSql('p')} tag, ${countrySql('p')} country, e.game_id g,
              MIN(COALESCE(NULLIF(e.start_at, 0), pr.date)) first, MAX(COALESCE(NULLIF(e.start_at, 0), pr.date)) last, COUNT(*) n
       FROM player_results pr JOIN players p ON p.discriminator = pr.discriminator JOIN events e ON e.event_id = pr.event_id
       GROUP BY pr.discriminator, e.game_id`
    );
    const groups = new Map<string, any[]>();
    for (const r of rows) {
      const k = `${String(r.tag).toLowerCase().replace(/\s+/g, '')}|${r.g}`;
      groups.set(k, [...(groups.get(k) || []), r]);
    }
    const items: HealthItem[] = [];
    for (const list of groups.values()) {
      if (list.length !== 2) continue;
      const [a, b] = list.sort((x: any, y: any) => x.first - y.first);
      if (a.country && b.country && a.country !== b.country) continue;
      if (Math.min(a.n, b.n) < 3) continue; // a one-off with a common tag isn't worth a look
      if (a.last > b.first + 30 * DAY) continue; // played at the same time: two people
      if (b.first - a.last > 400 * DAY) continue; // years apart: likely someone else
      const shared = await db.get<{ n: number }>(
        `SELECT COUNT(*) n FROM player_results x JOIN player_results y ON x.event_id = y.event_id WHERE x.discriminator = ? AND y.discriminator = ?`,
        [a.d, b.d]
      );
      if (shared?.n) continue;
      items.push({
        label: a.tag,
        sub: `Two accounts: ${a.n} results until ${fmtDate(a.last)}, then ${b.n} from ${fmtDate(b.first)}`,
        open: { kind: 'player', id: b.d, gameId: b.g },
        alt: { kind: 'player', id: a.d, gameId: a.g },
      });
      if (items.length >= MAX) break;
    }
    checks.push({
      id: 'duplicates',
      title: 'Possible duplicate players',
      why: 'One person on two start.gg accounts splits their results and rating in two. Only merge if it really is the same person.',
      severity: 'medium',
      count: items.length,
      items,
      fix: 'Open the newer account → Edit → merge the older one into it',
    });
  }

  // 8. Liquipedia: matches by tag to confirm, and top players with no link.
  if (await hasColumn('players', 'lp_match')) {
    const byTag = await db.all<any>(
      `SELECT p.discriminator d, ${tagSql('p')} tag, p.lp_page page FROM players p WHERE p.lp_match = 'name'
       ORDER BY (SELECT MAX(pr.date) FROM player_results pr WHERE pr.discriminator = p.discriminator) DESC`
    );
    checks.push({
      id: 'lp-confirm',
      title: 'Liquipedia matches to confirm',
      why: 'Linked by tag only (their Liquipedia page has no start.gg link). Worth a glance for the players you feature. Data from Liquipedia (liquipedia.net/fighters, CC-BY-SA 3.0).',
      severity: 'low',
      count: byTag.length,
      items: byTag.slice(0, MAX).map((r) => ({ label: r.tag, sub: `→ ${String(r.page).replace(/_/g, ' ')}`, open: { kind: 'player', id: r.d } })),
      fix: 'Open the player → That’s them / Not them',
    });
    const linked = new Set((await db.all<{ d: string }>(`SELECT discriminator d FROM players WHERE lp_page IS NOT NULL OR lp_match = 'none'`)).map((r) => r.d));
    const synced = (await db.get<{ n: number }>(`SELECT COUNT(*) n FROM sqlite_master WHERE name = 'lp_players'`))?.n;
    if (synced) {
      const unlinked = new Map<string, HealthItem>();
      for (const p of topList.filter((x) => x.rank <= 16).sort((a, b) => a.rank - b.rank))
        if (!linked.has(p.d) && !unlinked.has(p.d)) unlinked.set(p.d, { label: p.tag, sub: `#${p.rank} in ${p.game}`, open: { kind: 'player', id: p.d, gameId: p.gameId } });
      checks.push({
        id: 'lp-missing',
        title: 'Top 16 players not linked to Liquipedia',
        why: 'No real name, team or socials for them. Their page may use another name; link it by hand.',
        severity: 'low',
        count: unlinked.size,
        items: [...unlinked.values()].slice(0, MAX),
        fix: 'Open the player → Link a Liquipedia page…',
      });
    }
  }

  // 9. Events whose tier is far from Liquipedia's.
  {
    const rows = await db.all<any>(
      `SELECT t.tournament_id, t.name tname, e.name ename, e.tts_tier tier, e.lp_tier lp, e.tts_flag note
       FROM events e JOIN tournaments t ON t.tournament_id = e.tournament_id
       WHERE e.tts_flag IS NOT NULL AND e.tier_override IS NULL ORDER BY COALESCE(NULLIF(e.start_at, 0), t.start_at) DESC`
    );
    checks.push({
      id: 'tier-flags',
      title: 'Event tiers far from Liquipedia’s',
      why: 'Often a side bracket matched to the main event, or a tour stop with a thin bracket. Set the tier yourself if the computed one is wrong.',
      severity: 'low',
      count: rows.length,
      items: rows.slice(0, MAX).map((r) => ({ label: r.tname, sub: `${r.ename} · ${r.note}`, open: { kind: 'tournament', id: r.tournament_id } })),
      fix: 'Open the tournament → click the tier badge',
    });
  }

  const order = { high: 0, medium: 1, low: 2 } as const;
  checks.sort((a, b) => Number(a.count === 0) - Number(b.count === 0) || order[a.severity] - order[b.severity]);
  return { checks, at: now() };
}

function ordinal(n: number) {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] || 'th'}`;
}

/** True when the graphics know a character-art folder for this game. */
function hasArtFolder(game: string): boolean {
  return !!characterArtFolder(game);
}
