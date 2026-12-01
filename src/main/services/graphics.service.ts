// src/main/services/graphics.service.ts
//
// Writes the CSV files the Affinity v2 graphics read. One file per block on a
// graphic, with exactly as many rows as the block has cells, written to the
// same names in Pictures\AFGC 2026 v2\csv\v2 so Affinity only needs Refresh.
import fs from 'fs';
import path from 'path';
import { db } from '../db/database';
import { CircuitService, characterImageFile, GRAPHICS_ASSETS, MATCHUP_FRAME, RESULTS_ROW_FRAME, csvCell } from './circuit.service';
import { lookupFlags } from './flags';
import { flagFolders } from '../ipc/top8';

export const GRAPHICS_CSV_FOLDER = path.join(path.dirname(GRAPHICS_ASSETS), 'csv', 'v2');

/** Tour regions as the tours name them (Asia, Oceania, EMEA, NA, LATAM), in the order they are shown. */
const REGION_ORDER = ['Asia', 'Oceania', 'EMEA', 'NA', 'LATAM'];
export function regionLabel(region: string | null | undefined): string {
  switch ((region || '').toLowerCase()) {
    case 'asia': return 'Asia';
    case 'oceania': return 'Oceania';
    case 'europe': case 'middle east': case 'africa': case 'emea': return 'EMEA';
    case 'north america': case 'na': return 'NA';
    case 'south america': case 'latam': case 'latin america': return 'LATAM';
    default: return region || '';
  }
}

function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] || 'th';
  return `${n}${s}`;
}

type Row = Record<string, string | number | null | undefined>;

/** Places gained (+) or lost (-) since the last time the standings changed. Keeps two snapshots per
 *  graphic in csv/v2/.history so pressing "Update graphic files" twice doesn't reset the arrows;
 *  the snapshot only rolls over when somebody's points change. undefined = new to the standings. */
function rankMovement(prefix: string, list: { discriminator: string; totalPoints: number }[]): Map<string, number> {
  const dir = path.join(GRAPHICS_CSV_FOLDER, '.history');
  const file = path.join(dir, `${prefix.replace(/[\\/:*?"<>|]/g, '_')}.json`);
  const ranks: Record<string, number> = {};
  let lastPts: number | null = null, lastRank = 0;
  list.forEach((p, i) => { const r = p.totalPoints === lastPts ? lastRank : i + 1; lastPts = p.totalPoints; lastRank = r; ranks[p.discriminator] = r; });
  const key = list.map((p) => `${p.discriminator}:${p.totalPoints}`).join('|');
  let hist: { key?: string; prev?: Record<string, number>; curr?: Record<string, number> } = {};
  try { hist = JSON.parse(fs.readFileSync(file, 'utf-8')); } catch { /* first run */ }
  if (hist.key !== key) {
    hist = { key, prev: hist.curr || ranks, curr: ranks };
    try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(hist)); } catch { /* not fatal */ }
  }
  const prev = hist.prev || {};
  const out = new Map<string, number>();
  for (const d of Object.keys(ranks)) if (prev[d] !== undefined) out.set(d, prev[d] - ranks[d]);
  return out;
}

function writeCsv(file: string, header: string[], rows: Row[], padTo?: number): string {
  const all = [...rows];
  if (padTo) while (all.length < padTo) all.push({});
  if (padTo && all.length > padTo) all.length = padTo;
  const text = [header, ...all.map((r) => header.map((h) => (r[h] == null ? '' : String(r[h]))))]
    .map((line) => line.map(csvCell).join(','))
    .join('\r\n');
  fs.mkdirSync(GRAPHICS_CSV_FOLDER, { recursive: true });
  const full = path.join(GRAPHICS_CSV_FOLDER, file);
  try {
    fs.writeFileSync(full, '\uFEFF' + text, 'utf8');
  } catch (err: any) {
    // Affinity can hold a source file open; report it instead of failing the whole export.
    if (['EBUSY', 'EPERM', 'EACCES'].includes(err?.code)) {
      lockedFiles.push(file);
      return `${file} (locked)`;
    }
    throw err;
  }
  return file;
}

/** Files that another program (usually Affinity) had open during the last write. */
let lockedFiles: string[] = [];
function lockedNote(): string | undefined {
  if (!lockedFiles.length) return undefined;
  return `Couldn't update ${lockedFiles.join(', ')} because another program has it open. In Affinity, untick "Preview with record" (or close the file), then try again.`;
}

/** Tournament logo by loose name match in Assets\tournament logos (e.g. "Electric Clash 2026" → Electric_Clash.png). */
let logoFiles: string[] | null = null;
let logoMtime = 0;
export function tournamentLogo(name: string | null | undefined): string {
  if (!name) return '';
  const folder = path.join(GRAPHICS_ASSETS, 'tournament logos');
  // Read the folder again when it changes (a logo added while the app is open).
  let mtime = 0;
  try {
    mtime = fs.statSync(folder).mtimeMs;
  } catch {
    /* no folder */
  }
  if (mtime !== logoMtime) {
    logoFiles = null;
    logoMtime = mtime;
  }
  if (!logoFiles) {
    try {
      logoFiles = fs.readdirSync(folder).filter((f) => /\.(png|jpe?g|webp|svg)$/i.test(f));
    } catch {
      logoFiles = [];
    }
  }
  // Every word of the logo's file name must appear in the tournament name
  // (or be its initials, e.g. "cb" for COMBO BREAKER). Most words wins.
  const GENERIC = new Set(['allmode', 'darkmode', 'lightmode', 'logo', 'fff', 'white', 'black', 'png', 'webp', 'jpg', 'jpeg', 'svg', 'image', 'untitled']);
  const words = (s: string) =>
    s.toLowerCase()
      .replace(/\.(png|jpe?g|webp|svg)$/i, '')
      .split(/[^a-z0-9]+/)
      .map((w) => w.replace(/20\d\d$/, ''))
      .filter((w) => w && !/^\d+$/.test(w) && !GENERIC.has(w));
  const tw = words(name);
  const have = new Set(tw);
  const initials = tw.filter((w) => !/\d/.test(w)).map((w) => w[0]).join('');
  let best: { f: string; n: number } | null = null;
  for (const f of logoFiles) {
    const lw = words(f);
    if (!lw.length) continue;
    if (lw.every((w) => have.has(w) || (w.length >= 2 && w === initials)) && (!best || lw.length > best.n)) best = { f, n: lw.length };
  }
  return best ? path.join(folder, best.f) : '';
}

/** The name a tournament's logo is saved under: the series, without the year or edition number ("FightClub Championship 7" -> "FightClub Championship"), so every edition finds it. */
export function logoFileBase(tournament: string): string {
  const base = (tournament || '')
    .replace(/\b(19|20)\d\d\b/g, ' ')
    .replace(/\b\d+\b/g, ' ')
    .replace(/[<>:"/\\|?*#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return base || 'Tournament';
}

/**
 * Saves a logo for a tournament in Assets\tournament logos, as "<series>.png" (or the file's own
 * type). A logo it replaces, and other files that would match the same name, move to
 * tournament logos\_replaced, so the new one is the one used.
 */
export function importTournamentLogo(tournament: string, from: { file?: string; png?: Buffer; data?: Buffer; ext?: string }): { name: string; path: string } {
  const folder = path.join(GRAPHICS_ASSETS, 'tournament logos');
  fs.mkdirSync(folder, { recursive: true });
  const base = logoFileBase(tournament);
  const ext = (from.file ? path.extname(from.file).toLowerCase() || '.png' : from.ext || '.png').replace('.jpeg', '.jpg');
  if (from.file && !['.png', '.jpg', '.webp', '.svg'].includes(ext)) throw new Error('Use a PNG, JPG, WEBP or SVG logo.');
  const norm = (f: string) => f.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const target = path.join(folder, `${base}${ext}`);
  const old = path.join(folder, '_replaced');
  for (const f of fs.readdirSync(folder)) {
    if (/\.(png|jpe?g|webp|svg|avif)$/i.test(f) && norm(f) === norm(base)) {
      fs.mkdirSync(old, { recursive: true });
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      fs.renameSync(path.join(folder, f), path.join(old, `${stamp} ${f}`));
    }
  }
  if (from.file) fs.copyFileSync(from.file, target);
  else if (from.png || from.data) fs.writeFileSync(target, (from.png || from.data)!);
  logoFiles = null;
  return { name: path.basename(target), path: target };
}

export function gameLogo(abbr: string | null | undefined): string {
  if (!abbr) return '';
  const folder = path.join(GRAPHICS_ASSETS, 'game logos');
  for (const ext of ['png', 'webp', 'jpg']) {
    const f = path.join(folder, `${abbr}.${ext}`);
    if (fs.existsSync(f)) return f;
  }
  return '';
}

async function flagsFor(countries: string[]): Promise<string[]> {
  try {
    const flags = lookupFlags(countries, await flagFolders());
    return flags.map((f) => f.path || '');
  } catch {
    return countries.map(() => '');
  }
}

/* ───────────── circuits ───────────── */

export async function writeCircuitGraphics(circuitId: number): Promise<{ folder: string; files: string[]; warning?: string }> {
  logoFiles = null;
  lockedFiles = [];
  const circuits = new CircuitService();
  const circuit: any = await circuits.getById(circuitId);
  if (!circuit) throw new Error('Circuit not found');
  const game = await db.get<{ game_id: number; name: string; abbr: string | null }>(
    `SELECT cg.game_id, g.name, g.abbr FROM circuit_games cg JOIN games g ON g.startgg_id = cg.game_id WHERE cg.circuit_id = ? ORDER BY cg.display_order LIMIT 1`,
    [circuitId]
  );
  const gameName = game?.name || '';
  const prefix: string = circuit.graphics_prefix || circuit.name;
  const slots: number = Number(circuit.graphic_slots) || (circuit.exclude_auto_qualified_from_points ? 16 : 30);
  const limit: number = Number(circuit.qualification_limit) || 0;
  const separate = circuit.exclude_auto_qualified_from_points === 1;

  const standings = (await circuits.getLeaderboard(circuitId)) as any[];

  // Saved characters for this game.
  const chars = new Map<string, string>();
  if (game) {
    const rows = await db.all<{ discriminator: string; name: string }>(
      `SELECT pc.discriminator, c.name FROM player_characters pc JOIN characters c ON c.id = pc.character_id WHERE pc.game_id = ?`,
      [game.game_id]
    );
    for (const r of rows) if (!chars.has(r.discriminator)) chars.set(r.discriminator, r.name);
  }
  // Saved teams (up to 4 characters, first = main) override the single saved main.
  const teams = new Map<string, string[]>();
  if (game) {
    const rows = await db.all<{ discriminator: string; characters: string }>(`SELECT discriminator, characters FROM player_teams WHERE game_id = ?`, [game.game_id]).catch(() => []);
    for (const r of rows) {
      try {
        const list = JSON.parse(r.characters);
        if (Array.isArray(list) && list.length) teams.set(r.discriminator, list.filter(Boolean).slice(0, 4));
      } catch { /* ignore */ }
    }
  }
  const teamOf = (d: string) => teams.get(d) || (chars.get(d) ? [chars.get(d)!] : []);
  const teamFields = (p: any, frame: string): Row => {
    const t = teamOf(p.discriminator);
    const out: Row = {};
    for (let i = 0; i < 4; i++) {
      out[`Character${i + 1}`] = t[i] || '';
      out[`CharacterImage${i + 1}`] = t[i] ? characterImageFile(gameName, t[i], frame) : '';
    }
    return out;
  };
  const countryOf = (p: any) => p.customCountry || p.country || '';
  const flagList = await flagsFor(standings.map(countryOf));
  const flagOf = new Map(standings.map((p, i) => [p.discriminator, flagList[i]]));
  const base = (p: any, frame: string): Row => {
    const ch = teamOf(p.discriminator)[0] || '';
    return {
      Name: p.gamertag || '',
      Sponsor: p.prefix || '',
      // Sponsor with its own space, for "[SponsorPrefix][Name]" or "[Name][SponsorSuffix]" in one text box,
      // so players without a sponsor don't get a stray space.
      SponsorPrefix: p.prefix ? `${p.prefix} ` : '',
      SponsorSuffix: p.prefix ? ` ${p.prefix}` : '',
      FullName: [p.prefix, p.gamertag].filter(Boolean).join(' '),
      Points: p.totalPoints || 0,
      PointsText: `${p.totalPoints || 0} PTS`,
      Country: countryOf(p),
      Flag: flagOf.get(p.discriminator) || '',
      Character: ch,
      CharacterImage: ch ? characterImageFile(gameName, ch, frame) : '',
    };
  };

  const files: string[] = [];
  const now = Math.floor(Date.now() / 1000);
  const events = await db.all<{ event_id: number; tier_name: string; region: string; start_at: number; tname: string; results: number }>(
    `SELECT ct.event_id, ct.tier_name, ct.region, COALESCE(t.start_at, e.start_at, 0) AS start_at, t.name AS tname,
            (SELECT COUNT(*) FROM player_results pr WHERE pr.event_id = ct.event_id) AS results
     FROM circuit_tournaments ct JOIN events e ON e.event_id = ct.event_id JOIN tournaments t ON t.tournament_id = e.tournament_id
     WHERE ct.circuit_id = ? ORDER BY start_at`,
    [circuitId]
  );
  const upcoming = events.filter((e) => e.results === 0 && e.start_at > now - 5 * 86400);

  // ── Info (1 row) ──
  const INFO_COLS = ['Title', 'Game', 'Updated', 'QualifySpots', 'EventsLeft', 'NextEvent', 'NextEventDate', 'Hashtag'];
  const infoRow: Row = {};
  let aqCsvRows: Row[] = [];
  let aqCsvCols: string[] = [];
  let stCsvRows: Row[] = [];
  let stCsvCols: string[] = [];
  files.push(
    writeCsv(`${prefix} - Info.csv`, INFO_COLS, [
      Object.assign(infoRow, {
        Title: circuit.name,
        Game: gameName,
        Updated: `Updated ${new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`,
        QualifySpots: limit || '',
        EventsLeft: upcoming.length,
        NextEvent: upcoming[0]?.tname || '',
        NextEventDate: upcoming[0] ? new Date(upcoming[0].start_at * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '',
        Hashtag: circuit.hashtag || '',
      }),
    ])
  );

  // ── Auto qualifiers: one row per slot, in event order, open slots as placeholders ──
  const autoRules = await db.all<{ tier_group: string; max_placement: number }>(
    `SELECT tier_group, MAX(max_placement) AS max_placement FROM circuit_auto_qualify WHERE circuit_id = ? GROUP BY tier_group`,
    [circuitId]
  );
  const slotsByTier = new Map(autoRules.map((r) => [r.tier_group, r.max_placement]));
  const autoEvents = events.filter((e) => slotsByTier.has(e.tier_name));
  const hasPoints = !!(await db.get(`SELECT 1 FROM circuit_points_config WHERE circuit_id = ? AND points > 0 LIMIT 1`, [circuitId]));
  if (autoEvents.length && (separate || !hasPoints)) {
    const qualified = standings.filter((p) => p.autoQualified);
    const byEvent = new Map<number, any[]>();
    for (const p of qualified) {
      const ev = (p.events || []).filter((e: any) => e.auto_qualified).sort((a: any, b: any) => (a.start_at || 0) - (b.start_at || 0))[0];
      if (ev) byEvent.set(ev.event_id, [...(byEvent.get(ev.event_id) || []), { p, placement: ev.placement }]);
    }
    const rows: Row[] = [];
    for (const e of autoEvents) {
      const got = (byEvent.get(e.event_id) || []).sort((a, b) => a.placement - b.placement);
      const n = slotsByTier.get(e.tier_name) || 1;
      for (let i = 0; i < n; i++) {
        const g = got[i];
        const common = { Event: e.tname, EventLogo: tournamentLogo(e.tname), Tier: e.tier_name };
        if (g) rows.push({ ...base(g.p, 'autoQualifier'), ...teamFields(g.p, 'autoQualifier'), ...common, Filled: 'Yes', Placement: ordinal(g.placement) });
        else rows.push({ ...common, Filled: '', Placeholder: e.results ? 'TBD' : n > 1 ? `Top ${n} at ${e.tname}` : `Winner of ${e.tname}` });
      }
    }
    rows.forEach((r, i) => (r.Slot = i + 1));
    const aqSlots = Number(circuit.graphic_aq_slots) || rows.length;
    // Slots no tour event fills (e.g. the Tokon last chance qualifier at the Finals).
    const padEvent = circuit.graphic_pad_event || '';
    for (let i = rows.length; i < aqSlots; i++)
      rows.push({ Slot: i + 1, Filled: '', Event: padEvent, EventLogo: tournamentLogo(padEvent), Placeholder: circuit.graphic_pad_label || 'TBD' });
    aqCsvRows = rows;
    files.push(
      writeCsv(
        `${prefix} - ${hasPoints ? 'Auto Qualifiers' : 'Qualifiers'}.csv`,
        aqCsvCols = ['Slot', 'Filled', 'Name', 'Sponsor', 'SponsorPrefix', 'SponsorSuffix', 'FullName', 'Country', 'Flag', 'Character', 'CharacterImage',
         'Character1', 'CharacterImage1', 'Character2', 'CharacterImage2', 'Character3', 'CharacterImage3', 'Character4', 'CharacterImage4',
         'Event', 'EventLogo', 'Tier', 'Placement', 'Placeholder'],
        rows,
        aqSlots
      )
    );
  }

  // ── Standings ──
  if (hasPoints) {
    const list = standings.filter((p) => (separate ? !p.autoQualified : true) && (p.totalPoints > 0 || p.autoQualified));
    const plateDir = path.join(GRAPHICS_ASSETS, 'plates');
    // A graphic can have its own plates in plates/<prefix>/ (e.g. plates/AWT GGST/qualifying.png); falls back to plates/.
    const plate = (name: string) => {
      for (const dir of [path.join(plateDir, prefix), plateDir]) if (fs.existsSync(path.join(dir, name))) return path.join(dir, name);
      return '';
    };
    // Qualifying line: the last points spot (non-auto-qualified) and the first player outside it.
    const pointsRace = list.filter((p) => !p.autoQualified);
    const lastIn = limit ? pointsRace[limit - 1] : undefined;
    const firstOut = limit ? pointsRace[limit] : undefined;
    const moves = rankMovement(prefix, list);
    let nonAutoSeen = 0;
    let lastPts: number | null = null;
    let lastRank = 0;
    const allRows = list.map((p, i) => {
      const rank = p.totalPoints === lastPts ? lastRank : i + 1;
      lastPts = p.totalPoints;
      lastRank = rank;
      let status = '';
      if (p.autoQualified) status = 'Qualified';
      else {
        nonAutoSeen++;
        if (limit && nonAutoSeen <= limit) status = `Top ${limit}`;
        else if (p.regionalLeader) status = 'Region lead';
      }
      const rk = ordinal(rank);
      const tied = list.filter((x) => x.totalPoints === p.totalPoints).length > 1;
      const inside = status.startsWith('Top');
      let cutoff = '';
      if (limit && !p.autoQualified && lastIn) {
        if (inside) cutoff = firstOut ? (p.totalPoints === firstOut.totalPoints ? 'TIED AT CUTOFF' : `+${p.totalPoints - firstOut.totalPoints} OVER CUTOFF`) : 'IN';
        else cutoff = p.totalPoints === lastIn.totalPoints ? 'TIED AT CUTOFF' : `${lastIn.totalPoints - p.totalPoints} PTS TO CUTOFF`;
      }
      const mv = moves.get(p.discriminator);
      return {
        Rank: rk,
        RankTied: tied ? `T-${rk}` : rk,
        RankNumber: String(rank),
        RankSuffix: rk.slice(String(rank).length).toUpperCase(),
        ...base(p, 'leaderboard'),
        Region: regionLabel(p.mainRegion),
        Status: status,
        RegionTag: status === 'Region lead' ? `${regionLabel(p.mainRegion).toUpperCase()} LEADER` : '',
        Qualifying: inside || status === 'Qualified' || status === 'Region lead' ? 'Yes' : '',
        CutoffText: cutoff,
        Movement: mv === undefined ? '' : mv,
        MoveText: mv === undefined ? 'NEW' : mv > 0 ? `▲${mv}` : mv < 0 ? `▼${-mv}` : '–',
        EventsPlayed: (p.events || []).length,
        EventsText: `${(p.events || []).length} EVENT${(p.events || []).length === 1 ? '' : 'S'}`,
        Plate: separate ? '' : plate(p.autoQualified ? 'qualified.png' : inside ? 'qualifying.png' : 'normal.png') || (inside ? plate('normal.png') : ''),
      };
    });
    const rows = allRows.slice(0, slots);
    stCsvRows = rows;
    files.push(
      writeCsv(
        `${prefix} - Standings.csv`,
        stCsvCols = ['Rank', 'RankNumber', 'RankSuffix', 'RankTied', 'Name', 'Sponsor', 'SponsorPrefix', 'SponsorSuffix', 'FullName', 'Points', 'PointsText',
          'Country', 'Flag', 'Region', 'RegionTag', 'Status', 'Qualifying', 'CutoffText', 'Movement', 'MoveText', 'EventsPlayed', 'EventsText',
          'Character', 'CharacterImage', 'Plate'],
        rows,
        slots
      )
    );
    // ── Full leaderboard over as many pages as it takes: one Data Merge Layout of `slots` cells,
    // Generate makes one page per `slots` rows. Page fields repeat on every row of that page.
    const pageCount = Math.max(1, Math.ceil(allRows.length / slots));
    const paged: Row[] = [];
    for (let pg = 0; pg < pageCount; pg++) {
      const from = pg * slots + 1, to = Math.min(allRows.length, (pg + 1) * slots);
      const pageInfo = { PageNumber: pg + 1, PageCount: pageCount, PageText: `PAGE ${pg + 1} OF ${pageCount}`, PageRange: `RANKS ${from}–${to}` };
      for (let k = 0; k < slots; k++) paged.push({ ...infoRow, ...pageInfo, ...(allRows[pg * slots + k] || {}) });
    }
    files.push(writeCsv(`${prefix} - Leaderboard Pages.csv`, [...INFO_COLS, 'PageNumber', 'PageCount', 'PageText', 'PageRange', ...stCsvCols], paged));
  }

  // ── One stacked file for the whole graphic: Affinity runs each data source as its own pass, so a page
  // with several Data Merge Layouts needs a single source. Layouts read rows in order, the next layout
  // continuing where the previous one stopped: auto qualifier rows first (padded to the AQ cells), then
  // the standings (padded to the standing cells). Info columns repeat on every row for the plain text boxes.
  if (aqCsvRows.length && stCsvRows.length) {
    const aqSlots = Number(circuit.graphic_aq_slots) || aqCsvRows.length;
    const pad = (list: Row[], n: number) => { const out = list.slice(0, n); while (out.length < n) out.push({}); return out; };
    const cols = [...INFO_COLS, 'Section'];
    for (const c of [...aqCsvCols, ...stCsvCols]) if (!cols.includes(c)) cols.push(c);
    const stacked = [
      ...pad(aqCsvRows, aqSlots).map((r) => ({ ...infoRow, Section: 'Auto Qualifiers', ...r })),
      ...pad(stCsvRows, slots).map((r) => ({ ...infoRow, Section: 'Standings', ...r })),
    ];
    files.push(writeCsv(`${prefix} - Leaderboard.csv`, cols, stacked));
  }

  // ── Regional leaders and regional leaderboard ──
  if (Number(circuit.uses_regions) > 0 && Number(circuit.regional_leaders) > 0 && hasPoints) {
    const tourRegions = new Set(events.map((e) => regionLabel(e.region)).filter(Boolean));
    const regions = REGION_ORDER.filter((r) => tourRegions.has(r));
    const leaders = regions.map((r) => {
      const p = standings.find((x) => x.regionalLeader && regionLabel(x.mainRegion) === r);
      return p ? { Region: r, ...base(p, 'leaderboard') } : { Region: r };
    });
    files.push(
      writeCsv(`${prefix} - Region Leaders.csv`, ['Region', 'Name', 'Sponsor', 'SponsorPrefix', 'SponsorSuffix', 'FullName', 'Points', 'PointsText', 'Country', 'Flag', 'Character', 'CharacterImage'], leaders)
    );
    // Per region: the current regional leader and the 2 players closest to taking the spot.
    // Only players not already in (five-star win or the global top) can take it.
    const perRegion = 3;
    const board: Row[] = [];
    let globalNonAuto = 0;
    const topSet = new Set<string>();
    for (const p of standings) if (!p.autoQualified && p.totalPoints > 0 && ++globalNonAuto <= limit) topSet.add(p.discriminator);
    for (const r of regions) {
      const eligible = standings.filter(
        (p) => regionLabel(p.mainRegion) === r && !p.autoQualified && !topSet.has(p.discriminator) && p.totalPoints > 0
      );
      const lead = eligible[0]?.totalPoints || 0;
      for (let i = 0; i < perRegion; i++) {
        const p = eligible[i];
        if (!p) { board.push({ Region: r, RegionRank: ordinal(i + 1) }); continue; }
        board.push({
          Region: r,
          RegionRank: ordinal(i + 1),
          ...base(p, 'leaderboard'),
          Behind: i === 0 ? '' : lead - p.totalPoints,
          BehindText: i === 0 ? 'LEADER' : `-${lead - p.totalPoints} PTS`,
          Status: i === 0 ? 'Region lead' : 'Chasing',
        });
      }
    }
    files.push(
      writeCsv(
        `${prefix} - Regional Leaderboard.csv`,
        ['Region', 'RegionRank', 'Name', 'Sponsor', 'SponsorPrefix', 'SponsorSuffix', 'FullName', 'Points', 'PointsText', 'Behind', 'BehindText', 'Country', 'Flag', 'Character', 'CharacterImage', 'Status'],
        board
      )
    );
  }

  return { folder: GRAPHICS_CSV_FOLDER, files, warning: lockedNote() };
}

/* ───────────── Top 8 ───────────── */

export interface Top8Player {
  name: string;
  social?: string;
  country?: string;
  character?: string;
  placement?: string;
  points?: number;
}

async function eventRow(eventId: number | null, tournament: string, gameName: string, hashtags: string[]): Promise<Row> {
  const ev = eventId
    ? await db.get<{ start_at: number; num_entrants: number; abbr: string | null; tname: string }>(
        `SELECT COALESCE(t.start_at, e.start_at, 0) AS start_at, e.num_entrants, g.abbr, t.name AS tname
         FROM events e JOIN tournaments t ON t.tournament_id = e.tournament_id LEFT JOIN games g ON g.startgg_id = e.game_id WHERE e.event_id = ?`,
        [eventId]
      )
    : null;
  return {
    Tournament: tournament || ev?.tname || '',
    Game: gameName,
    Date: ev?.start_at ? new Date(ev.start_at * 1000).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '',
    Entrants: ev?.num_entrants || '',
    Hashtag: hashtags[0] || '',
    TourHashtag: hashtags[1] || '',
    TournamentLogo: tournamentLogo(tournament || ev?.tname),
    GameLogo: gameLogo(ev?.abbr),
  };
}
const EVENT_HEADER = ['Tournament', 'Game', 'Date', 'Entrants', 'Hashtag', 'TourHashtag', 'TournamentLogo', 'GameLogo'];

export async function writeTop8Graphics(data: {
  kind: 'matchups' | 'results';
  eventId: number | null;
  tournament: string;
  gameName: string;
  hashtags: string[];
  players: Top8Player[];
  notes?: Record<string, string>;
}): Promise<{ folder: string; files: string[]; warning?: string }> {
  logoFiles = null;
  lockedFiles = [];
  const files: string[] = [];
  files.push(writeCsv('Top 8 - Event.csv', EVENT_HEADER, [await eventRow(data.eventId, data.tournament, data.gameName, data.hashtags)]));
  const flags = await flagsFor(data.players.map((p) => p.country || ''));
  const side = (k: string, p: Top8Player | undefined, i: number): Row =>
    p
      ? {
          [`${k}_Name`]: p.name,
          [`${k}_Social`]: p.social || '',
          [`${k}_Country`]: p.country || '',
          [`${k}_Flag`]: flags[i] || '',
          [`${k}_Character`]: p.character || '',
          [`${k}_CharacterImage`]: p.character ? characterImageFile(data.gameName, p.character, MATCHUP_FRAME) : '',
        }
      : {};

  if (data.kind === 'matchups') {
    // Players arrive in bracket order: WS1 P1/P2, WS2 P1/P2, LR1A P1/P2, LR1B P1/P2.
    const matches: Array<[string, string, string]> = [
      ['WS1', 'Winners', 'Winners Semi-Final'],
      ['WS2', 'Winners', 'Winners Semi-Final'],
      ['LR1A', 'Losers', 'Losers Round 1'],
      ['LR1B', 'Losers', 'Losers Round 1'],
    ];
    const rows = matches.map(([Match, Bracket, Round], m) => ({
      Match, Bracket, Round,
      ...side('P1', data.players[m * 2], m * 2),
      ...side('P2', data.players[m * 2 + 1], m * 2 + 1),
    }));
    const fields = ['Name', 'Social', 'Country', 'Flag', 'Character', 'CharacterImage'];
    files.push(writeCsv('Top 8 - Matchups.csv', ['Match', 'Bracket', 'Round', ...fields.map((f) => `P1_${f}`), ...fields.map((f) => `P2_${f}`)], rows, 4));
  } else {
    const notes = data.notes || {};
    const row = (p: Top8Player, i: number, art: 'row' | 'full'): Row => {
      const n = parseInt(p.placement || '0') || 0;
      return {
        Placement: p.placement || '',
        PlaceNumber: n || '',
        PlaceSuffix: (p.placement || '').replace(/^\d+/, ''),
        Name: p.name,
        Social: p.social || '',
        Country: p.country || '',
        Flag: flags[i] || '',
        Character: p.character || '',
        [art === 'row' ? 'CharacterImage' : 'FullArt']: p.character ? characterImageFile(data.gameName, p.character, art === 'row' ? RESULTS_ROW_FRAME : undefined) : '',
        Points: p.points || '',
        PointsText: p.points ? `${p.points} PTS` : '',
        Note: notes[p.placement || ''] || '',
      };
    };
    const first = data.players.findIndex((p) => p.placement === '1st');
    const rest = data.players.map((p, i) => ({ p, i })).filter((x) => x.i !== first);
    files.push(
      writeCsv(
        'Top 8 - Results.csv',
        ['Placement', 'PlaceNumber', 'PlaceSuffix', 'Name', 'Social', 'Country', 'Flag', 'Character', 'CharacterImage', 'Points', 'PointsText', 'Note'],
        rest.map((x) => row(x.p, x.i, 'row')),
        7
      )
    );
    if (first >= 0) {
      files.push(
        writeCsv(
          'Top 8 - Champion.csv',
          ['Placement', 'PlaceNumber', 'PlaceSuffix', 'Name', 'Social', 'Country', 'Flag', 'Character', 'FullArt', 'Points', 'PointsText', 'Note', 'Tournament', 'Game'],
          [{ ...row(data.players[first], first, 'full'), Tournament: data.tournament, Game: data.gameName }]
        )
      );
    }
  }
  return { folder: GRAPHICS_CSV_FOLDER, files, warning: lockedNote() };
}
