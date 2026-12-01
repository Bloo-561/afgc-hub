// src/main/services/seeding-export.ts
//
// "Export for Google Sheets" (Seed an event / Seed by rating): a seeding workbook
// for a team of seeders, laid out like the EVO 2026 BBCF seeding chart:
//
//  • Seeding Chart: # | App seed (world rating) | Seeder 1–3 (dropdowns of every
//    entrant) | Picks (where the seeders agree or not) | Finalized Seeding
//    (dropdown) | Country | start.gg ID | Check (doubles are highlighted red).
//  • Player Data: every entrant with prefix, state, country, region, start.gg ID,
//    their start.gg results page for this game, world rank / rating, sets played
//    and the seed they ended up with in the finalized column (blank = not seeded yet).
//  • Notes: each entrant's best recent results from your data, plus a notes column
//    per seeder ("Tier expectation").
//  • Results: placements at the biggest recent events of this game that several
//    entrants played (CB26, Evo25 …), with how many events and their best finish.
//
// Open it in Google Drive (or File → Import → Upload) and the dropdowns, formulas
// and highlighting keep working. Full names aren't on start.gg's public API, so that
// column is left for you to fill.
import type { SeedResult } from '../../shared/api';
import { db } from '../db/database';
import { gameFamily } from '../rating/rankings.service';
import { getRegionForCountry } from './region-mapping';
import { findCountry } from './countries';
import { buildXlsx, Cell, Sheet, colName } from './xlsx';

const DAY = 86400;

const ORD = (n: number) => {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] || 'th'}`;
};

/** "Combo Breaker 2026" → "CB26", "Evo 2025" → "Evo25", "Frosty Faustings XVIII 2026" → "FFX26". */
export function shortCode(name: string, time: number): string {
  const named = /\b(?:19|20)(\d\d)\b/.exec(String(name || ''));
  const yy = named ? named[1] : String(new Date(time * 1000).getUTCFullYear()).slice(2);
  const words = String(name || '')
    .replace(/\b(19|20)\d\d\b/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w && !/^(the|of|at|and|presented|by|a)$/i.test(w));
  if (!words.length) return yy;
  if (words.length === 1) return `${words[0].slice(0, 5)}${yy}`;
  return `${words
    .slice(0, 4)
    .map((w) => (/^\d+$/.test(w) ? w : w[0].toUpperCase()))
    .join('')}${yy}`;
}

export async function seedingWorkbook(result: SeedResult): Promise<Buffer> {
  const rows = result.rows;
  const n = rows.length;
  const last = n + 1; // last data row in Seeding Chart / Player Data
  const family = result.gameId ? await gameFamily(result.gameId) : [];
  const ph = family.map(() => '?').join(',');

  // Unique handles (the dropdowns and lookups go by handle).
  const handle = new Map<string, string>();
  const used = new Map<string, number>();
  for (const r of rows) {
    const base = (r.gamertag || r.discriminator).trim();
    const k = base.toLowerCase();
    const c = (used.get(k) || 0) + 1;
    used.set(k, c);
    handle.set(r.discriminator, c === 1 ? base : `${base} (${c})`);
  }

  // Results of these entrants in this game (from your data).
  const discs = rows.map((r) => r.discriminator);
  const results: Array<{ d: string; event_id: number; placement: number; name: string; t: number; n: number; tier: string | null; score: number | null; type: string | null }> = [];
  if (family.length) {
    for (let i = 0; i < discs.length; i += 400) {
      const chunk = discs.slice(i, i + 400);
      results.push(
        ...(await db.all<any>(
          `SELECT pr.discriminator d, pr.event_id, pr.placement, t.name, COALESCE(NULLIF(e.start_at, 0), t.start_at, 0) t,
                  COALESCE(e.tts_entrants, e.num_entrants, pr.entrants, 0) n, COALESCE(e.tier_override, e.tts_tier) tier, e.tts_score score,
                  COALESCE(e.type_override, e.lp_tier_type) type
           FROM player_results pr JOIN events e ON e.event_id = pr.event_id JOIN tournaments t ON t.tournament_id = e.tournament_id
           WHERE e.game_id IN (${ph}) AND pr.discriminator IN (${chunk.map(() => '?').join(',')})`,
          [...family, ...chunk]
        ))
      );
    }
  }
  const nowTs = Math.floor(Date.now() / 1000);
  const byPlayer = new Map<string, typeof results>();
  for (const r of results) {
    const l = byPlayer.get(r.d) || [];
    l.push(r);
    byPlayer.set(r.d, l);
  }

  // Columns for the Results sheet: the strongest recent events several entrants played.
  const evStats = new Map<number, { name: string; t: number; n: number; tier: string | null; score: number; count: number; type: string | null }>();
  for (const r of results) {
    if (r.t < nowTs - 540 * DAY) continue;
    const s = evStats.get(r.event_id) || { name: r.name, t: r.t, n: r.n, tier: r.tier, score: r.score ?? 0, count: 0, type: r.type };
    s.count++;
    evStats.set(r.event_id, s);
  }
  const minShared = Math.min(3, Math.max(2, Math.ceil(n / 50)));
  const columns = [...evStats.entries()]
    .filter(([, s]) => s.count >= minShared && !/show ?match|exhibition/i.test(String(s.type ?? '')))
    .sort((a, b) => b[1].score - a[1].score || b[1].count - a[1].count)
    .slice(0, 24)
    .sort((a, b) => b[1].t - a[1].t);
  const codes = new Map<number, string>();
  const seenCodes = new Map<string, number>();
  for (const [id, s] of columns) {
    let c = shortCode(s.name, s.t);
    const k = (seenCodes.get(c) || 0) + 1;
    seenCodes.set(c, k);
    if (k > 1) c = `${c}-${k}`;
    codes.set(id, c);
  }

  const resultsLink = (d: string) =>
    /^[0-9a-f]{8}$/i.test(d) && result.gameId ? `https://start.gg/user/${d}/results?filter=${encodeURIComponent(JSON.stringify({ videogameId: [result.gameId] }))}` : '';
  const countryName = (c: string) => findCountry(c)?.name || c || '';

  const recent = (d: string) =>
    (byPlayer.get(d) || [])
      .filter((r) => r.t >= nowTs - 365 * DAY && !/show ?match|exhibition/i.test(String(r.type ?? '')))
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || a.placement - b.placement)
      .slice(0, 5)
      .sort((a, b) => b.t - a.t)
      .map((r) => `${ORD(r.placement)} ${shortCode(r.name, r.t)}${r.n ? ` (${r.n})` : ''}`)
      .join(' · ');

  const PD = `'Player Data'`;
  const handles = `${PD}!$B$2:$B$${last}`;

  // ── Player Data ──
  const pdHead = ['Prefix', 'Handle', 'Full Name', 'State/Province', 'Country', 'Region', 'SGG Discriminator', 'SGG Results Page', 'World rank', 'Rating', 'Sets', 'Last played', 'App seed', 'Finalized seed'];
  const pdRows: Cell[][] = [pdHead];
  rows.forEach((r, i) => {
    const list = byPlayer.get(r.discriminator) || [];
    const lastT = list.reduce((m, x) => Math.max(m, x.t), 0);
    const link = resultsLink(r.discriminator);
    const rr = i + 2;
    pdRows.push([
      r.prefix || '',
      handle.get(r.discriminator)!,
      '',
      r.state || '',
      countryName(r.country),
      getRegionForCountry(r.country) || '',
      r.discriminator,
      link ? { f: `HYPERLINK("${link}","Results")` } : '',
      r.worldRank ?? '',
      r.rating == null ? '' : Math.round(r.rating),
      r.sets || 0,
      lastT ? new Date(lastT * 1000).toISOString().slice(0, 10) : '',
      r.seed,
      { f: `IFERROR(MATCH(B${rr},'Seeding Chart'!$G$2:$G$${last},0),"")` },
    ]);
  });

  // ── Seeding Chart ──
  const scHead = ['#', 'App seed (world rating)', 'Seeder 1', 'Seeder 2', 'Seeder 3', 'Picks', 'Finalized Seeding', 'Country', 'SGG Discriminator', 'Check'];
  const scRows: Cell[][] = [scHead];
  rows.forEach((r, i) => {
    const rr = i + 2;
    scRows.push([
      i + 1,
      handle.get(r.discriminator)!,
      '',
      '',
      '',
      {
        f: `IF(COUNTA(C${rr}:E${rr})=0,"",IF(AND(OR(C${rr}=D${rr},D${rr}=""),OR(C${rr}=E${rr},E${rr}="")),C${rr},TEXTJOIN(" / ",TRUE,C${rr},IF(D${rr}<>C${rr},D${rr},""),IF(AND(E${rr}<>C${rr},E${rr}<>D${rr}),E${rr},""))))`,
      },
      '',
      { f: `IFERROR(VLOOKUP(G${rr},${PD}!$B$2:$E$${last},4,FALSE),"")` },
      { f: `IFERROR(VLOOKUP(G${rr},${PD}!$B$2:$G$${last},6,FALSE),"")` },
      { f: `IF(G${rr}="","",IF(COUNTIF($G$2:$G$${last},G${rr})>1,"Placed twice",""))` },
    ]);
  });
  // A short how-to beside the chart.
  const help = [
    'How to use',
    '1. Each seeder picks names in their column (dropdowns).',
    '2. "Picks" shows one name when everyone agrees, all of them when not.',
    '3. Put the final order in "Finalized Seeding".',
    '4. Doubles turn red; Player Data → Finalized seed shows who is still unplaced.',
    '"App seed" is the order by world rating from AFGC Hub.',
  ];
  help.forEach((t, i) => {
    const row = scRows[i] || (scRows[i] = []);
    while (row.length < 11) row.push('');
    row[11] = i === 0 ? { v: t, bold: true } : t;
  });

  // ── Notes ──
  const ntRows: Cell[][] = [['Handle', 'Country', 'World rank', 'App seed', 'Recent results (your data, last 12 months)', 'Seeder 1 notes', 'Seeder 2 notes', 'Seeder 3 notes']];
  rows.forEach((r) => ntRows.push([handle.get(r.discriminator)!, countryName(r.country), r.worldRank ?? '', r.seed, recent(r.discriminator), '', '', '']));

  // ── Results ──
  const rsHead: Cell[] = ['Handle', 'World rank', 'Events', 'Best', ...columns.map(([id]) => codes.get(id)!)];
  const rsSub: Cell[] = ['', '', '', '', ...columns.map(([, s]) => [s.tier && s.tier !== '—' ? s.tier : '', s.n ? `${s.n}` : ''].filter(Boolean).join(' · '))];
  const rsRows: Cell[][] = [rsHead, rsSub];
  const firstCol = colName(4);
  const lastCol = colName(Math.max(4, 3 + columns.length));
  rows.forEach((r, i) => {
    const rr = i + 3;
    const place = new Map((byPlayer.get(r.discriminator) || []).map((x) => [x.event_id, x.placement]));
    rsRows.push([
      handle.get(r.discriminator)!,
      r.worldRank ?? '',
      columns.length ? { f: `COUNT(${firstCol}${rr}:${lastCol}${rr})` } : 0,
      columns.length ? { f: `IFERROR(MIN(${firstCol}${rr}:${lastCol}${rr}),"")` } : '',
      ...columns.map(([id]) => place.get(id) ?? ''),
    ]);
  });
  const legend: Cell[][] = [[], ['Event', 'Date', 'Entrants', 'Tier']];
  for (const [id, s] of columns) legend.push([`${codes.get(id)} = ${s.name}`, new Date(s.t * 1000).toISOString().slice(0, 10), s.n || '', s.tier || '']);

  const sheets: Sheet[] = [
    {
      name: 'Seeding Chart',
      rows: scRows,
      widths: [5, 24, 22, 22, 22, 36, 24, 16, 16, 14, 3, 60],
      lists: [
        { cells: `C2:E${last}`, source: handles },
        { cells: `G2:G${last}`, source: handles },
      ],
      highlights: [
        { cells: `G2:G${last}`, formula: `AND(G2<>"",COUNTIF($G$2:$G$${last},G2)>1)`, color: 'red' },
        { cells: `F2:F${last}`, formula: `ISNUMBER(SEARCH(" / ",F2))`, color: 'gold' },
      ],
    },
    {
      name: 'Player Data',
      rows: pdRows,
      widths: [10, 24, 22, 16, 18, 16, 16, 12, 11, 9, 7, 12, 10, 14],
      autoFilter: true,
      highlights: [{ cells: `N2:N${last}`, formula: `N2=""`, color: 'gold' }],
    },
    { name: 'Notes', rows: ntRows, widths: [24, 18, 11, 10, 70, 40, 40, 40], autoFilter: true },
    { name: 'Results', rows: [...rsRows, ...legend], widths: [24, 11, 8, 7, ...columns.map(() => 9)], headerRows: 2 },
  ];
  return buildXlsx(sheets);
}
