// src/main/services/circuit.service.ts
import { BaseService } from './base.service';
import { getRegionForCountry } from './region-mapping';
import { qualifiers } from './qualification-sim';

export interface Circuit {
  id: number;
  name: string;
  start_date?: number;
  end_date?: number;
  has_points?: number;
  display_order?: number;
  archived?: number;
  exclude_auto_qualified_from_points?: number;
  pin_auto_qualified_to_top?: number;
  qualification_limit?: number;
  regional_leaders?: number;
  /** Region filters, region caps and regional leaders apply (off for most tours). */
  uses_regions?: number;
  /** '' = ties stay ties; 'tiers' = fewest counted results, then best placement tier by tier. */
  tiebreak?: string | null;
  /** Unix time: direct spots that are declined / can't be used transfer until then (null = no transfer rules). */
  transfer_deadline?: number | null;
}

/** What declined and unusable spots did on a tour, worked out with its leaderboard. */
export interface CircuitTransfers {
  waived: Array<{ discriminator: string; name: string }>;
  /** Direct spots nobody in range could take that joined the points spots. */
  extraPointSlots: number;
  /** Spots that went to the Last Chance Qualifier. */
  extraLcqSlots: number;
  notes: string[];
}
const transfersByCircuit = new Map<number, CircuitTransfers>();

export interface CircuitGame {
  game_id: number;
  name: string;
  display_order: number;
}

export interface CircuitTournament {
  event_id: number;
  tier_name: string;
  region: string;
  event_name: string;
  tournament_name: string;
  start_at: number;
}

export interface TierAutoQualifyInfo {
  enabled: boolean;
  cascadeDepth: number | null;
  /** Finals spots each event in the tier gives. */
  slots?: number;
}

/** Quotes a CSV cell when it contains commas, quotes or line breaks. */
/** Pass-down depth stored for "no limit" (the spot keeps passing down until someone takes it). */
export const NO_PASS_DOWN_LIMIT = 999;

export const ordinalPlace = (n: number): string => {
  const v = n % 100;
  return `${n}${v >= 11 && v <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] || 'th'}`;
};

export const csvCell = (value: unknown): string => {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/* ───────────── graphics assets (Affinity) ───────────── */

/**
 * Your graphics folder in Pictures: "AFGC 2026 v3" once it has an Assets folder, otherwise
 * "AFGC 2026 v2". Everything else (Assets, Font, csv, Exports) is found inside it.
 */
export const GRAPHICS_ROOT: string = (() => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const path = require('path') as typeof import('path');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const fs = require('fs') as typeof import('fs');
  const pics = path.join(require('os').homedir(), 'Pictures');
  const names = ['AFGC 2026 v3', 'AFGC 2026 v2'];
  return names.map((n) => path.join(pics, n)).find((d) => fs.existsSync(path.join(d, 'Assets'))) || path.join(pics, names[1]);
})();
/**
 * A picture saved with its old folder ("...\AFGC 2026 v2\Assets\game logos\GGST.png") found in
 * the folder you use now (v3), once the old one is gone.
 */
export function movedAsset(file: string): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const fs = require('fs') as typeof import('fs');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const path = require('path') as typeof import('path');
  if (!file || fs.existsSync(file)) return file;
  const m = /[\\/]AFGC 2026 v\d+[\\/](.+)$/i.exec(file);
  const alt = m ? path.join(GRAPHICS_ROOT, ...m[1].split(/[\\/]/)) : '';
  return alt && fs.existsSync(alt) ? alt : file;
}
/** Folder the Affinity templates read from (character images, flags, plates, logos). */
// eslint-disable-next-line @typescript-eslint/no-var-requires
export const GRAPHICS_ASSETS: string = require('path').join(GRAPHICS_ROOT, 'Assets');

/** Where circuit logos you import are saved. */
export const TOUR_LOGO_FOLDER: string = require('path').join(GRAPHICS_ASSETS, 'pro tour logos');

/** Logos the app already had for tours, used until a circuit has its own. */
const BUILT_IN_TOUR_LOGOS: Array<[RegExp, string]> = [
  [/gbvs|granblue/i, 'GBVSWT_Logo_White.png'],
  [/arc world tour|\bawt\b|t[oō]kon/i, 'AWT 26-27 Logo.png'],
];

/** A circuit's logo file: the one you imported, else the tour's built-in logo, else ''. */
export function circuitLogoFile(circuit: { name?: string | null; logo_file?: string | null } | null | undefined): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const fs = require('fs') as typeof import('fs');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const path = require('path') as typeof import('path');
  if (!circuit) return '';
  const own = circuit.logo_file ? movedAsset(circuit.logo_file) : '';
  if (own && fs.existsSync(own)) return own;
  const hit = BUILT_IN_TOUR_LOGOS.find(([re]) => re.test(circuit.name || ''));
  const f = hit ? path.join(TOUR_LOGO_FOLDER, hit[1]) : '';
  return f && fs.existsSync(f) ? f : '';
}

const GAME_IMAGE_FOLDERS: Array<[RegExp, string]> = [
  [/granblue/i, 'gbvsr'],
  [/strive/i, 'ggst'],
  [/central fiction|blazblue/i, 'bbcf'],
  [/under night|uni ?2|sys:? ?celes/i, 'uni2'],
  [/type lumina/i, 'mbtl'],
  [/actress again|current code|mbaacc/i, 'mbaacc'],
  [/fighterz|dbfz/i, 'dbfz'],
  [/rev ?2|xrd/i, 'rev2'],
  [/accent core|\+r\b/i, 'ggac+r'],
  [/skullgirls/i, 'sg2nd'],
  [/fighting climax|dfci/i, 'dfci'],
  [/t[oō]kon/i, 'Tokon'],
  [/avatar/i, 'Avatar'],
  [/persona 4|p4au?\b/i, 'P4AU'],
  [/arcana heart|\bah3\b/i, 'AH3MXSS'],
  [/million arthur|arcana blood|\bmaab\b/i, 'maab'],
];
/** Full art file names: "full_<Name>_0.png", or "file_<Name>_0.png" (the Avatar art). */
export const FULL_ART_RE = /^(?:full|file)_(.+)_0\.png$/i;
const folderCache = new Map<string, string[]>();
/** Forget the art file lists (after files were renamed). */
export function forgetArtFolders(): void {
  folderCache.clear();
  bgMem.clear();
  altMem.clear();
}

/**
 * Full path to a character's "full_<Name>_0.png" (or "file_<Name>_0.png") in the Affinity assets,
 * matching loosely (A.B.A → ABA, Happy Chaos → HappyChaos, Bedman? → Bed).
 * Empty when there is no such file.
 */
/** The character-art folder the graphics use for a game ('' when the graphics have none). */
export function characterArtFolder(gameName: string): string {
  const hit = GAME_IMAGE_FOLDERS.find(([re]) => re.test(gameName || ''));
  return hit ? hit[1] : '';
}

export function characterImageFile(gameName: string, character: string, frame?: string): string {
  if (!character) return '';
  // "Aang (2)" is Aang's second picture (file_Aang_1.png); falls back to the first when there's none.
  const vm = /^(.*?)\s*\((\d)\)$/.exec(character.trim());
  const variant = vm ? Number(vm[2]) - 1 : 0;
  if (vm) character = vm[1];
  const hit = GAME_IMAGE_FOLDERS.find(([re]) => re.test(gameName || ''));
  if (!hit) return '';
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const fs = require('fs') as typeof import('fs');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const path = require('path') as typeof import('path');
  const folder = path.join(GRAPHICS_ASSETS, 'character images', hit[1]);
  let files = folderCache.get(folder);
  if (!files) {
    try { files = fs.readdirSync(folder); } catch { files = []; }
    folderCache.set(folder, files);
  }
  const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '');
  const want = norm(character);
  let named = files
    .map((f) => ({ f, m: FULL_ART_RE.exec(f) }))
    .filter((x) => x.m)
    .map((x) => ({ f: x.f, n: norm(x.m![1]) }));
  // A character whose art has no _0 file ("file_Nightmare_Korra_1.png"): its first file.
  {
    const have = new Set(named.map((x) => x.n));
    for (const f of [...files].sort()) {
      const m = /^(?:full|file)_(.+)_(\d)\.png$/i.exec(f);
      if (m && !have.has(norm(m[1]))) {
        named.push({ f, n: norm(m[1]) });
        have.add(norm(m[1]));
      }
    }
  }
  // Marvel Tokon art lives in "Standing" as "<Name>_Standing.png".
  if (!named.length) {
    const standing = path.join(folder, 'Standing');
    let sfiles = folderCache.get(standing);
    if (!sfiles) {
      try { sfiles = fs.readdirSync(standing); } catch { sfiles = []; }
      folderCache.set(standing, sfiles);
    }
    named = sfiles
      .map((f) => ({ f: path.join('Standing', f), m: /^(.+?)_standing\.png$/i.exec(f) }))
      .filter((x) => x.m)
      .map((x) => ({ f: x.f, n: norm(x.m![1]) }));
  }
  // MBAACC art lives in "characters" as "full_<Name>_0.png".
  if (!named.length) {
    const sub = path.join(folder, 'characters');
    let cfiles = folderCache.get(sub);
    if (!cfiles) {
      try { cfiles = fs.readdirSync(sub); } catch { cfiles = []; }
      folderCache.set(sub, cfiles);
    }
    named = cfiles
      .map((f) => ({ f: path.join('characters', f), m: FULL_ART_RE.exec(f) }))
      .filter((x) => x.m)
      .map((x) => ({ f: x.f, n: norm(x.m![1]) }));
  }
  const exact = named.find((x) => x.n === want);
  const loose = exact || named.filter((x) => x.n && (want.startsWith(x.n) || x.n.startsWith(want))).sort((a, b) => b.n.length - a.n.length)[0];
  if (!loose) return '';
  // Several pictures of one character (_0, _1…): "Aang (2)" asks for _1; plain "Aang" gets the
  // default one (the picture without a background when the others have one).
  if (/_\d\.png$/i.test(loose.f)) {
    const have = artIndexes(path.join(folder, loose.f));
    if (have.length > 1) {
      const pick = vm && have.includes(variant) ? variant : defaultArtIndex(path.join(folder, loose.f));
      loose.f = loose.f.replace(/_\d\.png$/i, `_${pick}.png`);
    }
  } else if (vm && variant > 0 && /^Standing[\\/]/i.test(loose.f)) {
    // Tokon: "Peni Parker (2)" is the first action pose (Action\Peni_Parker_Fighting.png).
    const alt = artAlternates(path.join(folder, loose.f))[variant];
    if (alt) loose.f = path.relative(folder, alt);
  }
  // Use the crop made for this graphic's frame when there is one.
  const sub =
    frame === 'leaderboard' ? LEADERBOARD_FRAMES[hit[1]]
    : frame === 'autoQualifier' ? AUTO_QUALIFIER_FRAMES[hit[1]] || LEADERBOARD_FRAMES[hit[1]]
    : frame;
  if (sub) {
    const subDir = path.join(folder, sub);
    const framed = path.join(subDir, loose.f);
    if (fs.existsSync(framed)) return framed;
    // Hand-made crop folders name files after the character ("Lowain.png"). Not cached: the folder
    // may be filled while the app is open.
    let subFiles: string[] | null = null;
    try { subFiles = fs.readdirSync(subDir); } catch { subFiles = null; }
    if (subFiles) {
      const own = subFiles.find((f) => /\.(png|webp|jpe?g)$/i.test(f) && [loose.n, want].includes(norm(f.replace(/\.[^.]+$/, '').replace(/^(?:full|file)_|_0$|_standing$/gi, ''))));
      if (own) return path.join(subDir, own);
      return ''; // the frame folder exists but this character isn't in it yet: leave the frame empty
    }
  }
  return path.join(folder, loose.f);
}

/** Which numbered pictures a character has ("file_Aang_1.png" → [0, 1] when file_Aang_0.png is there too). */
export function artIndexes(file: string): number[] {
  if (!/_\d\.png$/i.test(file)) return [];
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const fs = require('fs') as typeof import('fs');
  const out: number[] = [];
  for (let v = 0; v <= 5; v++) if (fs.existsSync(file.replace(/_\d\.png$/i, `_${v}.png`))) out.push(v);
  return out;
}

const bgMem = new Map<string, boolean>();
/** The picture fills its whole frame (art with a background), rather than a cut-out on transparency. */
export function artHasBackground(file: string): boolean {
  const known = bgMem.get(file);
  if (known !== undefined) return known;
  let bg = false;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { nativeImage } = require('electron') as typeof import('electron');
    const img = nativeImage.createFromPath(file);
    if (!img.isEmpty()) {
      const small = img.resize({ width: 64, quality: 'good' });
      const { width, height } = small.getSize();
      const buf = small.toBitmap();
      let clear = 0;
      for (let i = 3; i < buf.length; i += 4) if (buf[i] < 10) clear++;
      bg = clear / Math.max(1, width * height) < 0.03;
    }
  } catch {
    bg = false;
  }
  bgMem.set(file, bg);
  return bg;
}

/** The picture plain "<Name>" uses: the first one without a background, else the first one. */
export function defaultArtIndex(file: string): number {
  const have = artIndexes(file);
  if (have.length < 2) return have[0] ?? 0;
  const at = (v: number) => file.replace(/_\d\.png$/i, `_${v}.png`);
  const clear = have.filter((v) => !artHasBackground(at(v)));
  return clear.length && clear.length < have.length ? clear[0] : have[0];
}

/** How a picture is told apart from the character's default one: '', "background" or "costume 2". */
export function artVariantLabel(file: string): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const path = require('path') as typeof import('path');
  if (/[\\/]Action[\\/][^\\/]+$/i.test(file)) {
    const standing = [...altMem.entries()].find(([, l]) => l.includes(file));
    const k = standing ? standing[1].indexOf(file) : 1;
    const many = standing ? standing[1].length > 2 : false;
    const extra = /_(no_?mask|mask)_/i.exec(path.basename(file))?.[1];
    return extra ? `action · ${extra.replace(/_/g, ' ').toLowerCase().replace('nomask', 'no mask')}` : many ? `action ${k}` : 'action';
  }
  const have = artIndexes(file);
  if (have.length < 2) return '';
  const v = Number(/_(\d)\.png$/i.exec(file)?.[1] ?? 0);
  const def = defaultArtIndex(file);
  if (v === def) return '';
  const at = (k: number) => file.replace(/_\d\.png$/i, `_${k}.png`);
  if (artHasBackground(file) && !artHasBackground(at(def))) return 'background';
  const order = [def, ...have.filter((k) => k !== def)];
  return `costume ${order.indexOf(v) + 1}`;
}

const altMem = new Map<string, string[]>();
/**
 * Tokon-style art: the standing picture first, then its action poses from the "Action" folder
 * next to "Standing" ("CaptainAmerica_Standing.png" → "Captain_America_Fighting.png";
 * Star-Lord has two). Other art: just the file.
 */
export function artAlternates(file: string): string[] {
  const m = /^(.*)[\\/]Standing[\\/]([^\\/]+?)_standing\.png$/i.exec(file);
  if (!m) return [file];
  const hit = altMem.get(file);
  if (hit) return hit;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const fs = require('fs') as typeof import('fs');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const path = require('path') as typeof import('path');
  const n = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '');
  const want = n(m[2]);
  const dir = path.join(m[1], 'Action');
  let list: string[] = [];
  try {
    list = fs.readdirSync(dir);
  } catch {
    list = [];
  }
  const out = [
    file,
    ...list
      .map((f) => ({ f, a: /^(.+?)_(?:fighting|figthing|action)\.png$/i.exec(f) }))
      .filter((x) => x.a && (n(x.a[1]) === want || n(x.a[1]).startsWith(want)))
      .sort((a, b) => a.f.localeCompare(b.f))
      .map((x) => path.join(dir, x.f)),
  ];
  altMem.set(file, out);
  return out;
}

/** The other pictures of a character (not its default one), as file indexes. */
export function artVariants(full: string): number[] {
  const have = artIndexes(full);
  if (have.length < 2) return [];
  const def = defaultArtIndex(full);
  return have.filter((v) => v !== def);
}

/** "Aang (2)" → "Aang". The picture number never shows on a graphic. */
export function characterBaseName(name: string): string {
  return String(name || '').replace(/\s*\(\d\)$/, '');
}

/** The game's folder in Assets\character images ('' when the game has none). */
export function characterFolder(gameName: string): string {
  const hit = GAME_IMAGE_FOLDERS.find(([re]) => re.test(gameName || ''));
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return hit ? (require('path') as typeof import('path')).join(GRAPHICS_ASSETS, 'character images', hit[1]) : '';
}

/** Crop folders per graphic. Leaderboard slots differ per tour; Top 8 matchups share one shape. */
const LEADERBOARD_FRAMES: Record<string, string> = { gbvsr: '520x60', ggst: 'framed 92x54', Tokon: 'framed 80x80' };
/** The GBVS World Tour graphic's auto-qualifier bars (face at the right end). */
const AUTO_QUALIFIER_FRAMES: Record<string, string> = { gbvsr: '520x60', Tokon: 'framed 80x80' };
export const MATCHUP_FRAME = 'framed 400x232';
/** Results page rows (2nd–7th): face on the left, filling the strip. 1st place keeps the full art. */
export const RESULTS_ROW_FRAME = 'framed 674x120';

/** Character names that have art in the Affinity assets for a game (from full_<Name>_0.png). */
export function characterNamesWithArt(gameName: string): string[] {
  const hit = GAME_IMAGE_FOLDERS.find(([re]) => re.test(gameName || ''));
  if (!hit) return [];
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const fs = require('fs') as typeof import('fs');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const path = require('path') as typeof import('path');
  try {
    return fs
      .readdirSync(path.join(GRAPHICS_ASSETS, 'character images', hit[1]))
      .map((f) => FULL_ART_RE.exec(f)?.[1] || '')
      .filter(Boolean)
      .concat(
        (() => {
          try {
            return fs.readdirSync(path.join(GRAPHICS_ASSETS, 'character images', hit[1], 'Standing'))
              .map((f) => /^(.+?)_standing\.png$/i.exec(f)?.[1]?.replace(/_/g, ' ') || '')
              .filter(Boolean);
          } catch {
            return [];
          }
        })()
      )
      .concat(
        (() => {
          // MBAACC keeps its art in "characters".
          try {
            return fs.readdirSync(path.join(GRAPHICS_ASSETS, 'character images', hit[1], 'characters'))
              .map((f) => FULL_ART_RE.exec(f)?.[1] || '')
              .filter(Boolean);
          } catch {
            return [];
          }
        })()
      );
  } catch {
    return [];
  }
}

const getOrdinalSuffix = (n: number): string => {
  if (n === 11 || n === 12 || n === 13) return 'th';
  const lastDigit = n % 10;
  if (lastDigit === 1) return 'st';
  if (lastDigit === 2) return 'nd';
  if (lastDigit === 3) return 'rd';
  return 'th';
};

export class CircuitService extends BaseService {
  async getAll(): Promise<Circuit[]> {
    return this.query(
      'SELECT * FROM circuits ORDER BY display_order ASC, start_date DESC'
    );
  }

  async getById(id: number): Promise<Circuit | null> {
    return this.queryOne('SELECT * FROM circuits WHERE id = ?', [id]);
  }

  async getCircuitGames(circuitId: number): Promise<CircuitGame[]> {
    return this.query(
      `SELECT 
         cg.game_id,
         g.name,
         cg.display_order
       FROM circuit_games cg
       JOIN games g ON cg.game_id = g.startgg_id
       WHERE cg.circuit_id = ?
       ORDER BY cg.display_order ASC`,
      [circuitId]
    );
  }

  async getCircuitTournaments(circuitId: number): Promise<CircuitTournament[]> {
    return this.query(
      `SELECT 
         ct.event_id,
         ct.tier_name,
         ct.region,
         e.name as event_name,
         t.name as tournament_name,
         t.start_at,
         t.end_at
       FROM circuit_tournaments ct
       JOIN events e ON ct.event_id = e.event_id
       JOIN tournaments t ON e.tournament_id = t.tournament_id
       WHERE ct.circuit_id = ?
       ORDER BY t.start_at DESC`,
      [circuitId]
    );
  }

  async getCircuitsForGame(gameId: number): Promise<Circuit[]> {
    return this.query(
      `SELECT c.*
       FROM circuits c
       JOIN circuit_games cg ON cg.circuit_id = c.id
       WHERE cg.game_id = ? AND c.archived = 0
       ORDER BY c.display_order ASC, c.start_date DESC`,
      [gameId]
    );
  }

  async createCircuit(data: {
    name: string;
    start_date?: number;
    end_date?: number;
    has_points?: number;
    games: number[];
    qualification_limit?: number;
  }): Promise<{ success: boolean; message: string; circuitId?: number }> {
    try {
      if (!data.name || data.name.trim() === '') {
        return { success: false, message: 'Circuit name is required' };
      }
      if (!data.games || data.games.length === 0) {
        return { success: false, message: 'At least one game must be selected' };
      }

      const result = await this.run(
        `INSERT INTO circuits 
         (name, start_date, end_date, has_points, display_order, archived, qualification_limit)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          data.name.trim(),
          data.start_date || null,
          data.end_date || null,
          data.has_points ?? 1,
          0,
          0,
          data.qualification_limit || 8,
        ]
      );

      const circuitId = result.lastID;

      for (const gameId of data.games) {
        await this.run(
          `INSERT INTO circuit_games (circuit_id, game_id, display_order)
           VALUES (?, ?, ?)`,
          [circuitId, gameId, 0]
        );
      }

      return {
        success: true,
        message: `Circuit "${data.name}" created with ${data.games.length} games`,
        circuitId,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return { success: false, message: errorMessage };
    }
  }

  async editCircuitGames(data: {
    circuit_id: number;
    games: number[];
  }): Promise<{ success: boolean; message: string }> {
    try {
      if (!data.games || data.games.length === 0) {
        return { success: false, message: 'At least one game must be selected' };
      }

      await this.run('DELETE FROM circuit_games WHERE circuit_id = ?', [data.circuit_id]);

      for (const gameId of data.games) {
        await this.run(
          `INSERT INTO circuit_games (circuit_id, game_id, display_order)
           VALUES (?, ?, ?)`,
          [data.circuit_id, gameId, 0]
        );
      }

      return {
        success: true,
        message: `Circuit games updated with ${data.games.length} games`,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return { success: false, message: errorMessage };
    }
  }

  async updateCircuitSetting(circuitId: number, setting: string, value: any): Promise<{ success: boolean }> {
    const allowed = [
      'name', 'start_date', 'end_date', 'has_points', 'display_order', 'archived',
      'exclude_auto_qualified_from_points', 'pin_auto_qualified_to_top', 'qualification_limit',
      'regional_leaders', 'uses_regions', 'tiebreak', 'transfer_deadline',
    ];
    if (!allowed.includes(setting)) return { success: false };
    try {
      await this.run(
        `UPDATE circuits SET ${setting} = ? WHERE id = ?`,
        [value, circuitId]
      );
      return { success: true };
    } catch (error) {
      console.error('Error updating circuit setting:', error);
      return { success: false };
    }
  }

  // ── Region rules ──
  /** Declined spots and where unusable spots went, as of the tour's leaderboard now. */
  async getTransfers(circuitId: number): Promise<CircuitTransfers> {
    await this.getLeaderboard(circuitId);
    return transfersByCircuit.get(circuitId) || { waived: [], extraPointSlots: 0, extraLcqSlots: 0, notes: [] };
  }

  /** Mark (or unmark) a player as having declined their Finals spot on a tour. */
  async setWaived(circuitId: number, discriminator: string, on: boolean): Promise<CircuitTransfers> {
    if (on) await this.run('INSERT OR REPLACE INTO circuit_waivers (circuit_id, discriminator, waived_at) VALUES (?, ?, ?)', [circuitId, String(discriminator), Math.floor(Date.now() / 1000)]);
    else await this.run('DELETE FROM circuit_waivers WHERE circuit_id = ? AND discriminator = ?', [circuitId, String(discriminator)]);
    return this.getTransfers(circuitId);
  }

  async getRegionRules(circuitId: number): Promise<any[]> {
    return this.query(
      `SELECT * FROM circuit_region_rules
       WHERE circuit_id = ?
       ORDER BY tier_group ASC, region_name ASC`,
      [circuitId]
    );
  }

  async addRegionRule(data: {
    circuit_id: number;
    region_name: string;
    max_events: number;
    tier_group?: string;
  }): Promise<{ success: boolean; message: string }> {
    try {
      if (!data.region_name || !data.region_name.trim()) {
        return { success: false, message: 'Region name is required' };
      }
      if (!data.max_events || data.max_events < 1) {
        return { success: false, message: 'Max events must be at least 1' };
      }

      const tierGroup = data.tier_group || '*';

      const existing = await this.queryOne(
        `SELECT id FROM circuit_region_rules
         WHERE circuit_id = ? AND region_name = ? AND tier_group = ?`,
        [data.circuit_id, data.region_name.trim(), tierGroup]
      );

      if (existing) {
        await this.run(
          'UPDATE circuit_region_rules SET max_events = ? WHERE id = ?',
          [data.max_events, existing.id]
        );
      } else {
        await this.run(
          `INSERT INTO circuit_region_rules (circuit_id, region_name, max_events, tier_group)
           VALUES (?, ?, ?, ?)`,
          [data.circuit_id, data.region_name.trim(), data.max_events, tierGroup]
        );
      }

      return { success: true, message: `Rule saved for ${data.region_name} (${tierGroup})` };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return { success: false, message: errorMessage };
    }
  }

  async deleteRegionRule(id: number): Promise<{ success: boolean }> {
    try {
      await this.run('DELETE FROM circuit_region_rules WHERE id = ?', [id]);
      return { success: true };
    } catch (error) {
      console.error('Error deleting region rule:', error);
      return { success: false };
    }
  }

  // ── Points Configuration ──
  async getPointsConfig(circuitId: number): Promise<any[]> {
    return this.query(
      `SELECT * FROM circuit_points_config WHERE circuit_id = ? ORDER BY tier_order ASC, placement_order ASC`,
      [circuitId]
    );
  }

  async addPointsConfig(data: {
    circuit_id: number;
    tier_name: string;
    tier_group?: string;
    best_limit: number;
    placement: string;
    points: number;
    tier_order: number;
    placement_order: number;
  }): Promise<{ success: boolean; message: string }> {
    try {
      await this.run(
        `INSERT INTO circuit_points_config 
         (circuit_id, tier_name, tier_group, best_limit, placement, points, tier_order, placement_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          data.circuit_id,
          data.tier_name,
          data.tier_group || null,
          data.best_limit,
          data.placement,
          data.points,
          data.tier_order,
          data.placement_order,
        ]
      );

      return { success: true, message: 'Points configuration added successfully' };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return { success: false, message: errorMessage };
    }
  }

  async deletePointsConfig(id: number): Promise<{ success: boolean }> {
    try {
      await this.run('DELETE FROM circuit_points_config WHERE id = ?', [id]);
      return { success: true };
    } catch (error) {
      console.error('Error deleting config:', error);
      return { success: false };
    }
  }

  // ── Tier-level Auto-Qualify ──
  async getTierAutoQualify(circuitId: number): Promise<{ [tier: string]: TierAutoQualifyInfo }> {
    const rules = await this.query<{
      tier_group: string;
      max_placement: number;
      cascade_to_placement: number | null;
    }>(
      'SELECT tier_group, max_placement, cascade_to_placement FROM circuit_auto_qualify WHERE circuit_id = ?',
      [circuitId]
    );

    const result: { [tier: string]: TierAutoQualifyInfo } = {};
    for (const rule of rules) {
      const existing = result[rule.tier_group];
      const cascade = rule.cascade_to_placement && rule.cascade_to_placement > 0
        ? rule.cascade_to_placement
        : null;
      if (!existing) {
        result[rule.tier_group] = { enabled: true, cascadeDepth: cascade, slots: rule.max_placement || 1 };
      } else {
        existing.slots = Math.max(existing.slots || 1, rule.max_placement || 1);
        if (cascade && (!existing.cascadeDepth || cascade > existing.cascadeDepth)) {
          existing.cascadeDepth = cascade;
        }
      }
    }
    return result;
  }

  async setTierAutoQualify(data: {
    circuit_id: number;
    tier_group: string;
    enabled: boolean;
    cascade_depth?: number | null;
  }): Promise<{ success: boolean; message: string }> {
    try {
      if (!data.tier_group || !data.tier_group.trim()) {
        return { success: false, message: 'Tier name is required' };
      }

      if (data.enabled) {
        const cascade =
          data.cascade_depth && data.cascade_depth > 0 ? data.cascade_depth : null;

        const existing = await this.queryOne<{ id: number }>(
          'SELECT id FROM circuit_auto_qualify WHERE circuit_id = ? AND tier_group = ?',
          [data.circuit_id, data.tier_group]
        );

        if (existing) {
          await this.run(
            'UPDATE circuit_auto_qualify SET max_placement = MAX(1, COALESCE(max_placement, 1)), cascade_to_placement = ? WHERE id = ?',
            [cascade, existing.id]
          );
        } else {
          await this.run(
            `INSERT INTO circuit_auto_qualify (circuit_id, tier_group, max_placement, cascade_to_placement)
             VALUES (?, ?, 1, ?)`,
            [data.circuit_id, data.tier_group, cascade]
          );
        }

        return {
          success: true,
          message: `Tier "${data.tier_group}" is now an auto-qualifier${cascade ? ` (cascade to ${cascade})` : ''}`,
        };
      } else {
        await this.run(
          'DELETE FROM circuit_auto_qualify WHERE circuit_id = ? AND tier_group = ?',
          [data.circuit_id, data.tier_group]
        );
        return { success: true, message: `Tier "${data.tier_group}" is no longer an auto-qualifier` };
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return { success: false, message: errorMessage };
    }
  }

  // ── Direct qualification (no points) ──
  //
  // A qualifier tier gives each of its events `slots` Finals spots. A spot goes to the
  // highest-placed player who isn't qualified yet, passing down no further than
  // `pass_down_to` (null = no limit, e.g. the Pro-Bending Circuit; 3 = Arc World Tour).
  async saveQualifierTier(data: {
    circuit_id: number;
    old_name?: string | null;
    tier_name: string;
    slots: number;
    pass_down_to?: number | null;
  }): Promise<{ success: boolean; message: string }> {
    try {
      const name = (data.tier_name || '').trim();
      if (!name) return { success: false, message: 'Give the qualifier tier a name' };
      const slots = Math.max(1, Math.min(16, Math.floor(Number(data.slots) || 1)));
      const passDown = data.pass_down_to && Number(data.pass_down_to) > 0 ? Math.floor(Number(data.pass_down_to)) : NO_PASS_DOWN_LIMIT;
      if (passDown < slots) return { success: false, message: `Pass-down has to reach at least ${ordinalPlace(slots)} place for ${slots} spots` };
      const oldName = (data.old_name || '').trim();
      if (name !== oldName) {
        const taken = await this.queryOne('SELECT 1 FROM circuit_points_config WHERE circuit_id = ? AND tier_name = ?', [data.circuit_id, name]);
        if (taken) return { success: false, message: `There is already a tier called "${name}"` };
      }
      const order = oldName
        ? (await this.queryOne<{ o: number }>('SELECT MIN(tier_order) AS o FROM circuit_points_config WHERE circuit_id = ? AND tier_name = ?', [data.circuit_id, oldName]))?.o ?? 0
        : ((await this.queryOne<{ o: number }>('SELECT MAX(tier_order) AS o FROM circuit_points_config WHERE circuit_id = ?', [data.circuit_id]))?.o ?? -1) + 1;
      for (const t of [oldName, name].filter(Boolean)) {
        await this.run('DELETE FROM circuit_points_config WHERE circuit_id = ? AND tier_name = ?', [data.circuit_id, t]);
        await this.run('DELETE FROM circuit_auto_qualify WHERE circuit_id = ? AND tier_group = ?', [data.circuit_id, t]);
      }
      for (let i = 0; i < slots; i++) {
        await this.run(
          `INSERT INTO circuit_points_config (circuit_id, tier_name, tier_group, best_limit, placement, points, tier_order, placement_order, auto_qualify)
           VALUES (?, ?, ?, 1, ?, 0, ?, ?, 1)`,
          [data.circuit_id, name, name, ordinalPlace(i + 1), order, i]
        );
      }
      await this.run(
        'INSERT INTO circuit_auto_qualify (circuit_id, tier_group, max_placement, cascade_to_placement) VALUES (?, ?, ?, ?)',
        [data.circuit_id, name, slots, passDown]
      );
      if (oldName && oldName !== name) {
        await this.run('UPDATE circuit_tournaments SET tier_name = ? WHERE circuit_id = ? AND tier_name = ?', [name, data.circuit_id, oldName]);
      }
      const reach = passDown >= NO_PASS_DOWN_LIMIT ? 'passes down with no limit' : `passes down to ${ordinalPlace(passDown)}`;
      return { success: true, message: `"${name}": ${slots} spot${slots === 1 ? '' : 's'} per event, ${reach}` };
    } catch (error) {
      return { success: false, message: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  /** Saves the circuit's logo file (or clears it). */
  async setLogoFile(circuitId: number, file: string | null): Promise<void> {
    await this.run('UPDATE circuits SET logo_file = ? WHERE id = ?', [file, circuitId]);
  }

  // ── Regions ──
  async getRegions(): Promise<string[]> {
    const results = await this.query<{ name: string }>(
      'SELECT name FROM regions ORDER BY name ASC'
    );
    return results.map(r => r.name);
  }

  async addRegion(name: string): Promise<{ success: boolean; message: string }> {
    try {
      const existing = await this.queryOne(
        'SELECT 1 FROM regions WHERE name = ?',
        [name.trim()]
      );
      if (existing) {
        return { success: false, message: 'Region already exists' };
      }
      await this.run(
        'INSERT INTO regions (name, created_at) VALUES (?, ?)',
        [name.trim(), Math.floor(Date.now() / 1000)]
      );
      return { success: true, message: `Region "${name}" added` };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return { success: false, message: errorMessage };
    }
  }

  async deleteRegion(name: string): Promise<{ success: boolean; message: string }> {
    try {
      const inUse = await this.queryOne(
        'SELECT 1 FROM circuit_tournaments WHERE region = ? LIMIT 1',
        [name]
      );
      if (inUse) {
        return {
          success: false,
          message: `Region "${name}" is in use by one or more events. Reassign those events first.`
        };
      }

      await this.run('DELETE FROM regions WHERE name = ?', [name]);
      return { success: true, message: `Region "${name}" deleted` };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return { success: false, message: errorMessage };
    }
  }

  async editRegion(oldName: string, newName: string): Promise<{ success: boolean; message: string }> {
    try {
      if (!newName || newName.trim() === '') {
        return { success: false, message: 'Region name cannot be empty' };
      }

      const existing = await this.queryOne(
        'SELECT 1 FROM regions WHERE name = ? AND name != ?',
        [newName.trim(), oldName]
      );
      if (existing) {
        return { success: false, message: `Region "${newName}" already exists` };
      }

      await this.run(
        'UPDATE regions SET name = ? WHERE name = ?',
        [newName.trim(), oldName]
      );

      await this.run(
        'UPDATE circuit_tournaments SET region = ? WHERE region = ?',
        [newName.trim(), oldName]
      );

      return { success: true, message: `Region "${oldName}" renamed to "${newName}"` };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return { success: false, message: errorMessage };
    }
  }

  async addEventToCircuit(data: {
    circuit_id: number;
    event_id: number;
    tier_name: string;
    region?: string;
  }): Promise<{ success: boolean; message: string }> {
    try {
      const existing = await this.queryOne(
        'SELECT 1 FROM circuit_tournaments WHERE circuit_id = ? AND event_id = ?',
        [data.circuit_id, data.event_id]
      );

      if (existing) {
        return { success: false, message: 'Event already in this circuit' };
      }

      await this.run(
        `INSERT INTO circuit_tournaments (circuit_id, event_id, tier_name, region)
         VALUES (?, ?, ?, ?)`,
        [data.circuit_id, data.event_id, data.tier_name, data.region || null]
      );

      return { success: true, message: 'Event added to circuit' };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return { success: false, message: errorMessage };
    }
  }

  async removeEventFromCircuit(circuitId: number, eventId: number): Promise<{ success: boolean }> {
    try {
      await this.run(
        'DELETE FROM circuit_tournaments WHERE circuit_id = ? AND event_id = ?',
        [circuitId, eventId]
      );
      return { success: true };
    } catch (error) {
      return { success: false };
    }
  }

  async editEventInCircuit(data: {
    circuit_id: number;
    event_id: number;
    tier_name?: string;
    region?: string;
  }): Promise<{ success: boolean; message: string }> {
    try {
      const updates: string[] = [];
      const values: any[] = [];

      if (data.tier_name !== undefined) {
        updates.push('tier_name = ?');
        values.push(data.tier_name);
      }
      if (data.region !== undefined) {
        updates.push('region = ?');
        values.push(data.region);
      }

      if (updates.length === 0) {
        return { success: false, message: 'No changes to apply' };
      }

      values.push(data.circuit_id, data.event_id);

      await this.run(
        `UPDATE circuit_tournaments 
         SET ${updates.join(', ')} 
         WHERE circuit_id = ? AND event_id = ?`,
        values
      );

      return { success: true, message: 'Event updated successfully' };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return { success: false, message: errorMessage };
    }
  }

  async getAvailableEvents(circuitId: number, gameId?: number): Promise<any[]> {
    const circuitGames = await this.getCircuitGames(circuitId);
    const gameIds = circuitGames.map(g => g.game_id);

    if (gameIds.length === 0) {
      return [];
    }

    let sql = `
      SELECT 
        e.event_id,
        e.name as event_name,
        t.name as tournament_name,
        t.tournament_id,
        t.start_at,
        g.name as game_name,
        e.num_entrants
      FROM events e
      JOIN tournaments t ON e.tournament_id = t.tournament_id
      JOIN games g ON e.game_id = g.startgg_id
      WHERE e.event_id NOT IN (
        SELECT event_id FROM circuit_tournaments WHERE circuit_id = ?
      )
      AND e.game_id IN (${gameIds.map(() => '?').join(',')})
    `;
    const params: any[] = [circuitId, ...gameIds];

    if (gameId) {
      sql += ' AND e.game_id = ?';
      params.push(gameId);
    }

    sql += ' AND e.standings_imported = 1';
    sql += ' ORDER BY t.start_at DESC';

    return this.query(sql, params);
  }

  /** A player's characters for a game, in order (first = main). Falls back to their saved main. */
  async getPlayerTeam(discriminator: string, gameId: number): Promise<string[]> {
    const row = await this.queryOne<{ characters: string }>('SELECT characters FROM player_teams WHERE discriminator = ? AND game_id = ?', [discriminator, gameId]);
    try {
      const list = row ? JSON.parse(row.characters) : [];
      if (Array.isArray(list) && list.length) return list.filter(Boolean).slice(0, 4);
    } catch { /* fall through */ }
    const main = await this.queryOne<{ name: string }>(
      `SELECT c.name FROM player_characters pc JOIN characters c ON c.id = pc.character_id WHERE pc.discriminator = ? AND pc.game_id = ? LIMIT 1`,
      [discriminator, gameId]
    );
    return main ? [main.name] : [];
  }

  async setPlayerTeam(discriminator: string, gameId: number, characters: string[]): Promise<{ success: boolean }> {
    const list = (characters || []).map((c) => (c || '').trim()).filter(Boolean).slice(0, 4);
    await this.run(
      `INSERT INTO player_teams (discriminator, game_id, characters) VALUES (?, ?, ?)
       ON CONFLICT(discriminator, game_id) DO UPDATE SET characters = excluded.characters`,
      [discriminator, gameId, JSON.stringify(list)]
    );
    return { success: true };
  }

  /** Sets (or clears, with null) the tour region a player counts toward. */
  async setPlayerRegion(discriminator: string, region: string | null): Promise<{ success: boolean }> {
    await this.run('UPDATE players SET custom_region = ? WHERE discriminator = ?', [region || null, discriminator]);
    return { success: true };
  }

  async getCircuitTiers(circuitId: number): Promise<string[]> {
    const results = await this.query<{ tier_name: string }>(
      'SELECT DISTINCT tier_name FROM circuit_points_config WHERE circuit_id = ? ORDER BY tier_order ASC',
      [circuitId]
    );
    return results.map(r => r.tier_name);
  }

  async getLeaderboard(
    circuitId: number,
    gameId?: number,
    region?: string
  ): Promise<any[]> {
    try {
      const circuit = await this.getById(circuitId);
      const separateAutoQualified = circuit?.exclude_auto_qualified_from_points === 1;
      let qualificationLimit = circuit?.qualification_limit || 8;
      // Players who declined their Finals spot: they take no spot and aren't on the board.
      const waivedRows = await this.query<{ discriminator: string }>('SELECT discriminator FROM circuit_waivers WHERE circuit_id = ?', [circuitId]).catch(() => []);
      const waived = new Set(waivedRows.map((r) => String(r.discriminator)));
      const transferDeadline = Number((circuit as any)?.transfer_deadline) || 0;
      const transfers: CircuitTransfers = { waived: [], extraPointSlots: 0, extraLcqSlots: 0, notes: [] };

      const events = await this.query<{
        event_id: number;
        tier_name: string;
        region: string;
        start_at: number;
        tournament_name?: string;
      }>(
        `SELECT 
           ct.event_id, 
           ct.tier_name, 
           ct.region,
           e.start_at,
           (SELECT t.name FROM tournaments t WHERE t.tournament_id = e.tournament_id) AS tournament_name
         FROM circuit_tournaments ct
         JOIN events e ON ct.event_id = e.event_id
         WHERE ct.circuit_id = ?`,
        [circuitId]
      );

      if (events.length === 0) {
        return [];
      }

      const eventIds = events.map(e => e.event_id);
      const placeholders = eventIds.map(() => '?').join(',');

      const results = await this.query<any>(
        `SELECT 
           pr.discriminator,
           pr.event_id,
           pr.placement,
           COALESCE(NULLIF(p.custom_gamertag, ''), p.gamertag) AS gamertag,
           COALESCE(NULLIF(p.custom_prefix, ''), p.prefix) AS prefix,
           p.country,
           p.custom_country,
           p.custom_region,
           e.name as event_name,
           t.name as tournament_name
         FROM player_results pr
         JOIN events e ON pr.event_id = e.event_id
         JOIN tournaments t ON e.tournament_id = t.tournament_id
         LEFT JOIN players p ON pr.discriminator = p.discriminator
         WHERE pr.event_id IN (${placeholders})
         ORDER BY pr.placement ASC`,
        eventIds
      );

      if (results.length === 0) {
        return [];
      }

      const pointsConfigs = await this.getPointsConfig(circuitId);

      const tierMap: { [key: string]: any[] } = {};
      for (const config of pointsConfigs) {
        if (!tierMap[config.tier_name]) {
          tierMap[config.tier_name] = [];
        }
        tierMap[config.tier_name].push({
          placement: config.placement,
          points: config.points,
          placement_order: config.placement_order,
          best_limit: config.best_limit,
        });
      }

      // ── Load tier-level auto-qualify rules ──
      const autoQualRules = await this.query<{
        tier_group: string;
        max_placement: number;
        cascade_to_placement: number | null;
      }>(
        'SELECT tier_group, max_placement, cascade_to_placement FROM circuit_auto_qualify WHERE circuit_id = ?',
        [circuitId]
      );

      // Merge multiple rows per tier into one rule
      const autoQualByTier: { [tier: string]: { slots: number; cascadeTo: number } } = {};
      for (const rule of autoQualRules) {
        const cascade = rule.cascade_to_placement && rule.cascade_to_placement > 0
          ? rule.cascade_to_placement
          : rule.max_placement;
        const existing = autoQualByTier[rule.tier_group];
        if (!existing) {
          autoQualByTier[rule.tier_group] = {
            slots: rule.max_placement,
            cascadeTo: cascade,
          };
        } else {
          existing.slots = Math.max(existing.slots, rule.max_placement);
          existing.cascadeTo = Math.max(existing.cascadeTo, cascade);
        }
      }

      // Region caps only count on a tour that uses regions.
      const regionRules = Number((circuit as any)?.uses_regions) > 0
        ? await this.query<{
            region_name: string;
            max_events: number;
            tier_group: string;
          }>(
            `SELECT region_name, max_events, tier_group FROM circuit_region_rules
             WHERE circuit_id = ?`,
            [circuitId]
          )
        : [];

      // ─────────────────────────────────────────────────────────────
      // ── Auto-Qualify Pre-Pass (chronological cascade) ──
      //
      // Process events in date order. For each event whose tier is an
      // auto-qualifier, award up to `slots` auto-qual slots to the
      // highest-placed players not yet qualified. Cascade only looks
      // down to `cascadeTo` placement.
      // ─────────────────────────────────────────────────────────────
      const globallyQualified = new Set<string>();
      const autoQualifiedByEvent = new Map<number, Set<string>>();

      const chronoEvents = [...events].sort(
        (a, b) => (a.start_at || 0) - (b.start_at || 0)
      );
      // Lookups by event id (instead of scanning every event / every result each time).
      const eventById = new Map(events.map(e => [e.event_id, e] as const));
      const resultsByEvent = new Map<number, any[]>();
      for (const r of results) {
        const list = resultsByEvent.get(r.event_id);
        if (list) list.push(r); else resultsByEvent.set(r.event_id, [r]);
      }

      for (const event of chronoEvents) {
        const tierName = event.tier_name;
        if (!tierName) continue;

        const rule = autoQualByTier[tierName];
        if (!rule) continue;

        const eventStandings = [...(resultsByEvent.get(event.event_id) || [])]
          .sort((a, b) => a.placement - b.placement);

        let awarded = 0;
        const evName = (event as any).tournament_name || (event as any).event_name || 'an event';

        for (const standing of eventStandings) {
          if (awarded >= rule.slots) break;
          if (standing.placement > rule.cascadeTo) break;
          if (globallyQualified.has(standing.discriminator)) continue;
          if (waived.has(String(standing.discriminator))) {
            // Declined. Earned after the transfer deadline: the spot goes to the Last Chance Qualifier, no pass-down.
            if (transferDeadline && (event.start_at || 0) > transferDeadline) {
              awarded++;
              transfers.extraLcqSlots++;
              transfers.notes.push(`${evName}: the declined spot goes to the Last Chance Qualifier (earned after the transfer deadline).`);
            }
            continue;
          }

          globallyQualified.add(standing.discriminator);
          awarded++;

          if (!autoQualifiedByEvent.has(event.event_id)) {
            autoQualifiedByEvent.set(event.event_id, new Set());
          }
          autoQualifiedByEvent.get(event.event_id)!.add(standing.discriminator);
        }
        // A spot nobody in range could take (all already qualified, declined or ineligible): on a tour with
        // transfer rules it joins the points spots, or the Last Chance Qualifier when there are no points.
        if (transferDeadline && eventStandings.length && awarded < rule.slots) {
          const lost = rule.slots - awarded;
          if (circuit?.has_points) {
            transfers.extraPointSlots += lost;
            transfers.notes.push(`${evName}: ${lost} spot${lost === 1 ? '' : 's'} nobody in range could take, added to the points spots.`);
          } else {
            transfers.extraLcqSlots += lost;
            transfers.notes.push(`${evName}: ${lost} spot${lost === 1 ? '' : 's'} nobody in range could take, added to the Last Chance Qualifier.`);
          }
        }
      }
      qualificationLimit += transfers.extraPointSlots;

      // ── Main aggregation loop ──
      const playerPoints: { [key: string]: {
        discriminator: string;
        gamertag: string;
        prefix: string;
        country: string;
        customCountry: string | null;
        customRegion: string | null;
        region: string;
        totalPoints: number;
        events: any[];
        autoQualified: boolean;
        bestEvents: any[];
        hasPoints: boolean;
        tierBreakdown: { [key: string]: { events: any[]; total: number; bestLimit: number } };
      }} = {};

      for (const result of results) {
        const event = eventById.get(result.event_id);
        if (!event) continue;

        const tierName = event.tier_name;
        const tierConfigs = tierMap[tierName] || [];

        let points = 0;
        let matchedPlacement = '';

        const autoQualified = !!(
          autoQualifiedByEvent.get(result.event_id)?.has(result.discriminator)
        );

        for (const config of tierConfigs) {
          const placementStr = config.placement.toLowerCase();
          if (placementStr === '1st' && result.placement === 1) {
            points = config.points;
            matchedPlacement = config.placement;
            break;
          } else if (placementStr === '2nd' && result.placement === 2) {
            points = config.points;
            matchedPlacement = config.placement;
            break;
          } else if (placementStr === '3rd' && result.placement === 3) {
            points = config.points;
            matchedPlacement = config.placement;
            break;
          } else if (placementStr === '4th' && result.placement === 4) {
            points = config.points;
            matchedPlacement = config.placement;
            break;
          } else if (placementStr === '5th' && result.placement === 5) {
            points = config.points;
            matchedPlacement = config.placement;
            break;
          } else if (placementStr === '6th' && result.placement === 6) {
            points = config.points;
            matchedPlacement = config.placement;
            break;
          } else if (placementStr === '7th' && result.placement === 7) {
            points = config.points;
            matchedPlacement = config.placement;
            break;
          } else if (placementStr === '8th' && result.placement === 8) {
            points = config.points;
            matchedPlacement = config.placement;
            break;
          } else if (placementStr.startsWith('top') && placementStr.includes(' ')) {
            const topNum = parseInt(placementStr.split(' ')[1]);
            if (result.placement <= topNum) {
              points = config.points;
              matchedPlacement = config.placement;
              break;
            }
          } else if (placementStr.includes('-') && placementStr.includes('th')) {
            const parts = placementStr.split('-');
            if (parts.length === 2) {
              const start = parseInt(parts[0]);
              const end = parseInt(parts[1]);
              if (!isNaN(start) && !isNaN(end) && result.placement >= start && result.placement <= end) {
                points = config.points;
                matchedPlacement = config.placement;
                break;
              }
            }
          }
        }

        if (points === 0 && !autoQualified) {
          continue;
        }

        if (!playerPoints[result.discriminator]) {
          playerPoints[result.discriminator] = {
            discriminator: result.discriminator,
            gamertag: result.gamertag || result.discriminator,
            prefix: result.prefix || '',
            country: result.country || '',
            customCountry: result.custom_country || null,
            customRegion: result.custom_region || null,
            region: event.region || 'Unknown',
            totalPoints: 0,
            events: [],
            autoQualified: false,
            bestEvents: [],
            hasPoints: false,
            tierBreakdown: {},
          };
        }

        if (points > 0) {
          playerPoints[result.discriminator].hasPoints = true;
        }

        playerPoints[result.discriminator].events.push({
          event_id: result.event_id,
          event_name: result.event_name,
          tournament_name: result.tournament_name,
          tier: tierName,
          region: event.region || 'Unknown',
          placement: result.placement,
          points: points,
          matched_placement: matchedPlacement,
          auto_qualified: autoQualified,
          start_at: event.start_at || 0,
        });

        if (autoQualified) {
          playerPoints[result.discriminator].autoQualified = true;
        }
      }

      const finalStandings: any[] = [];

      for (const disc in playerPoints) {
        const player = playerPoints[disc];

        if (!player.hasPoints && !player.autoQualified) {
          continue;
        }

        const tierEvents: { [key: string]: any[] } = {};
        for (const event of player.events) {
          if (!tierEvents[event.tier]) {
            tierEvents[event.tier] = [];
          }
          tierEvents[event.tier].push(event);
        }

        const tierBreakdown: { [key: string]: { events: any[]; total: number; bestLimit: number } } = {};
        const droppedByRegion: any[] = [];
        let totalPoints = 0;
        const bestEvents: any[] = [];

        // ── Main region ──
        const validRegionsList = regionRules.map(r => r.region_name);
        const allCircuitRegions = Array.from(new Set([
          ...validRegionsList,
          ...player.events.map(e => e.region).filter(Boolean),
        ]));

        let mainRegion: string | null = null;
        // A tour region set on the player wins over their country (e.g. a
        // player from the Caribbean who competes in North America).
        if (player.customRegion) {
          mainRegion = allCircuitRegions.find(r => r.toLowerCase() === player.customRegion!.toLowerCase()) || player.customRegion;
        }
        const countryToTry = player.customCountry || player.country;
        if (!mainRegion && countryToTry) {
          const mapped = getRegionForCountry(countryToTry);
          if (mapped) {
            const match = allCircuitRegions.find(
              r => r.toLowerCase() === mapped.toLowerCase()
            );
            if (match) mainRegion = match;
            // EMEA: Middle East and Africa count with Europe when the tour has no region of their own.
            else if ((mapped === 'Middle East' || mapped === 'Africa') && allCircuitRegions.some((r) => r.toLowerCase() === 'europe'))
              mainRegion = allCircuitRegions.find((r) => r.toLowerCase() === 'europe') || null;
          }
        }

        if (!mainRegion) {
          const regionTotalsAll: { [region: string]: number } = {};
          for (const evt of player.events) {
            const r = evt.region || 'Unknown';
            regionTotalsAll[r] = (regionTotalsAll[r] || 0) + evt.points;
          }
          mainRegion = Object.keys(regionTotalsAll).sort(
            (a, b) => regionTotalsAll[b] - regionTotalsAll[a]
          )[0] || 'Unknown';
        }

        const mainRegionSource: 'override' | 'custom' | 'country' | 'auto' =
          player.customRegion ? 'override' :
          player.customCountry && getRegionForCountry(player.customCountry) ? 'custom' :
          player.country && getRegionForCountry(player.country) ? 'country' :
          'auto';

        // ── Per-tier aggregation ──
        for (const tierName in tierEvents) {
          const tierConfigs = tierMap[tierName] || [];
          const bestLimit = tierConfigs.length > 0 ? tierConfigs[0].best_limit : 1;

          const tierRules: { region_name: string; max_events: number }[] = [];
          for (const rule of regionRules) {
            if (rule.tier_group === tierName) {
              tierRules.push({ region_name: rule.region_name, max_events: rule.max_events });
            }
          }

          let selected: any[] = [];

          if (tierRules.length > 0) {
            const maxInRegion = Math.max(...tierRules.map(r => r.max_events));

            const byRegion: { [region: string]: any[] } = {};
            for (const evt of tierEvents[tierName]) {
              const r = evt.region || 'Unknown';
              if (!byRegion[r]) byRegion[r] = [];
              byRegion[r].push(evt);
            }

            const regionTotals: { [region: string]: number } = {};
            for (const r in byRegion) {
              regionTotals[r] = byRegion[r].reduce((sum, e) => sum + e.points, 0);
            }
            // The region that counts double is whichever gives the most points in the end
            // (its best `maxInRegion` events plus the best of the rest), not just the
            // region with the biggest raw total; ties go to the bigger raw total.
            const extraFor = Math.max(0, bestLimit - maxInRegion);
            const countedIf = (main: string) =>
              [...(byRegion[main] || [])].sort((a, b) => b.points - a.points).slice(0, maxInRegion).reduce((s2, e) => s2 + e.points, 0) +
              Object.keys(byRegion)
                .filter((r) => r !== main)
                .flatMap((r) => byRegion[r])
                .sort((a, b) => b.points - a.points)
                .slice(0, extraFor)
                .reduce((s2, e) => s2 + e.points, 0);
            const mainRegionForTier = Object.keys(regionTotals).sort(
              (a, b) => countedIf(b) - countedIf(a) || regionTotals[b] - regionTotals[a]
            )[0] || 'Unknown';

            const inRegionSorted = (byRegion[mainRegionForTier] || []).sort((a, b) => b.points - a.points);
            const inRegionKept = inRegionSorted.slice(0, maxInRegion);
            const inRegionDropped = inRegionSorted.slice(maxInRegion);

            const others: any[] = [];
            for (const r in byRegion) {
              if (r === mainRegionForTier) continue;
              others.push(...byRegion[r]);
            }
            others.sort((a, b) => b.points - a.points);
            const extraSlots = Math.max(0, bestLimit - maxInRegion);
            const extraKept = others.slice(0, extraSlots);
            const extraDropped = others.slice(extraSlots);

            selected = [...inRegionKept, ...extraKept];

            for (const d of inRegionDropped) {
              droppedByRegion.push({
                ...d,
                dropped_reason: `${tierName}: max ${maxInRegion} from main region ${mainRegionForTier}`,
              });
            }
            for (const d of extraDropped) {
              droppedByRegion.push({
                ...d,
                dropped_reason: `${tierName}: max ${extraSlots} from other regions`,
              });
            }
          } else {
            const sorted = [...tierEvents[tierName]].sort((a, b) => b.points - a.points);
            selected = sorted.slice(0, bestLimit);
          }

          let tierTotal = 0;
          for (const evt of selected) {
            tierTotal += evt.points;
            totalPoints += evt.points;
          }

          tierBreakdown[tierName] = {
            events: selected,
            total: tierTotal,
            bestLimit: bestLimit,
          };

          bestEvents.push(...selected);
        }

        bestEvents.sort((a, b) => b.points - a.points);

        finalStandings.push({
          ...player,
          mainRegion,
          mainRegionSource,
          totalPoints,
          bestEvents,
          tierBreakdown,
          eventCount: player.events.length,
          droppedByRegion,
        });
      }

      for (const p of finalStandings) if (waived.has(String(p.discriminator))) transfers.waived.push({ discriminator: String(p.discriminator), name: [p.prefix, p.gamertag].filter(Boolean).join(' ') });
      for (const d of waived) if (!transfers.waived.some((w) => w.discriminator === d)) transfers.waived.push({ discriminator: d, name: d });
      if (!region || region === 'all') transfersByCircuit.set(circuitId, transfers);
      let filteredStandings = finalStandings.filter(p => (p.totalPoints > 0 || p.autoQualified) && !waived.has(String(p.discriminator)));

      // ── Regional point leaders (if the tour ended today) ──
      // After auto-qualifiers and the global top N, the best remaining player
      // of each tour region also qualifies. Worked out on the global table so
      // it is the same in every region view.
      const regionalSlots = Number((circuit as any)?.uses_regions) > 0 ? Math.max(0, Number((circuit as any)?.regional_leaders || 0)) : 0;
      if (regionalSlots > 0) {
        const tourRegions = [...new Set(events.map(e => e.region).filter(r => r && r !== 'Unknown'))];
        const today = qualifiers(
          filteredStandings.map(p => p.totalPoints),
          filteredStandings.map(p => (p.autoQualified ? 1 : 0)),
          filteredStandings.map(p => p.mainRegion),
          qualificationLimit,
          tourRegions,
          regionalSlots
        );
        filteredStandings = filteredStandings.map((p, i) => ({ ...p, regionalLeader: today.regional[i] > 0 }));
      }

      if (region && region !== 'all') {
        filteredStandings = filteredStandings.filter(p =>
          (p.mainRegion || '').toLowerCase() === region.toLowerCase()
        );
      }

      // Ties on points: left as ties, or broken the tour's way ('tiers': fewest counted results, then the
      // best placement at the top tier, then the next tier down, …).
      const tierOrder = [...new Map((pointsConfigs as any[]).slice().sort((a, b) => (a.tier_order ?? 0) - (b.tier_order ?? 0)).map((c) => [c.tier_name, 1])).keys()];
      const bestAt = (p: any, tier: string) => Math.min(Infinity, ...(p.events || []).filter((e: any) => e.tier === tier && e.placement > 0).map((e: any) => e.placement));
      const tiebreak = (a: any, b: any): number => {
        if (String((circuit as any)?.tiebreak || '') !== 'tiers') return 0;
        const used = (p: any) => (p.bestEvents || []).filter((e: any) => e.points > 0).length;
        if (used(a) !== used(b)) return used(a) - used(b);
        // Only the tiers with a direct spot when the tour has them (the Arc tour's Platinum+ and Platinum), else every tier.
        const directTiers = tierOrder.filter((t) => autoQualByTier[t]);
        for (const t of directTiers.length ? directTiers : tierOrder) {
          const x = bestAt(a, t);
          const y = bestAt(b, t);
          if (x !== y) return x - y;
        }
        return 0;
      };
      filteredStandings.sort((a, b) => b.totalPoints - a.totalPoints || tiebreak(a, b));

      // ── Ties ──
      let rankedStandings: any[] = [];
      let currentRank = 1;
      let i = 0;

      while (i < filteredStandings.length) {
        const currentPoints = filteredStandings[i].totalPoints;
        let j = i;
        while (j < filteredStandings.length && filteredStandings[j].totalPoints === currentPoints && (j === i || tiebreak(filteredStandings[j - 1], filteredStandings[j]) === 0)) {
          j++;
        }
        const rankToUse = currentRank;
        const isTie = j - i > 1;
        for (let k = i; k < j; k++) {
          rankedStandings.push({
            ...filteredStandings[k],
            rank: rankToUse,
            displayRank: isTie ? `T-${rankToUse}${getOrdinalSuffix(rankToUse)}` : `${rankToUse}${getOrdinalSuffix(rankToUse)}`,
          });
        }
        i = j;
        currentRank = j + 1;
      }

      // ── Bubble Watch ──
      const maxQualifiers = qualificationLimit || 8;
      const now = Math.floor(Date.now() / 1000);

      const allCircuitEvents = await this.getCircuitTournaments(circuitId);
      const remainingEvents = allCircuitEvents.filter(e => e.start_at > now);

      const maxPointsByTier: { [tier: string]: number } = {};
      for (const config of pointsConfigs) {
        const current = maxPointsByTier[config.tier_name] || 0;
        if (config.points > current) {
          maxPointsByTier[config.tier_name] = config.points;
        }
      }

      let totalRemainingPoints = 0;
      for (const evt of remainingEvents) {
        totalRemainingPoints += maxPointsByTier[evt.tier_name] || 0;
      }

      const nonAutoQualifiedPlayers = rankedStandings.filter(p => !p.autoQualified);
      const nonAutoRankOf = new Map<string, number>(nonAutoQualifiedPlayers.map((p, i) => [p.discriminator, i] as const));

      const qualifyingNonAuto = nonAutoQualifiedPlayers.slice(0, maxQualifiers);
      const cutoffPoints = qualifyingNonAuto[qualifyingNonAuto.length - 1]?.totalPoints || 0;

      const maxPossiblePointsForCutoff = cutoffPoints + totalRemainingPoints;

      rankedStandings = rankedStandings.map((player) => {
        let status = 'qualified';
        const pointsBehind = Math.max(0, cutoffPoints - player.totalPoints);
        const canStillQualify = pointsBehind <= totalRemainingPoints;
        const isMathematicallySafe = player.totalPoints > maxPossiblePointsForCutoff;

        if (player.autoQualified) {
          status = 'safe';
        } else {
          const nonAutoRank = nonAutoRankOf.get(player.discriminator) ?? -1;

          if (nonAutoRank !== -1 && nonAutoRank < maxQualifiers) {
            if (isMathematicallySafe) {
              status = 'safe';
            } else {
              status = 'bubble';
            }
          } else if (canStillQualify) {
            status = 'bubble';
          } else {
            status = 'outside';
          }
        }

        return {
          ...player,
          status,
          maxPossiblePoints: player.totalPoints + totalRemainingPoints,
          pointsBehind: pointsBehind,
          remainingEvents: remainingEvents.length,
          isMathematicallySafe,
          canStillQualify,
          isAutoQualified: player.autoQualified,
        };
      });

      if (separateAutoQualified) {
        const qualified = rankedStandings.filter(p => p.autoQualified);
        const nonQualified = rankedStandings.filter(p => !p.autoQualified);

        const qualifiedRanked = qualified.map((p, i) => ({ ...p, rank: i + 1, group: 'auto-qualified' }));
        const nonQualifiedRanked = nonQualified.map((p, i) => ({ ...p, rank: i + 1, group: 'standings' }));

        return [...qualifiedRanked, ...nonQualifiedRanked];
      }

      return rankedStandings;
    } catch (error) {
      console.error('Error calculating leaderboard:', error);
      return [];
    }
  }

  /**
   * One CSV row per graphic, for Affinity Publisher's Data Merge: every slot
   * on the graphic gets its own numbered fields (AQ1_Name, P01_Name,
   * P01_Points…), so a single record fills the whole page with no ranges.
   * Empty slots export as blanks so the template still lines up.
   */
  async exportGraphicData(
    circuitId: number,
    data: { autoQualifiers: any[]; standings: any[]; gameName?: string; qualifiedPlate?: string; normalPlate?: string }
  ): Promise<{ success: boolean; data: string; fileName: string; message?: string }> {
    try {
      const circuit = await this.getById(circuitId);
      const circuitName = circuit?.name || 'circuit';
      const all = [...data.autoQualifiers, ...data.standings];
      let flags: Array<{ path: string | null; file: string }> = [];
      try {
        const { lookupFlags } = await import('./flags');
        const { flagFolders } = await import('../ipc/top8');
        flags = lookupFlags(all.map((p) => p.country || ''), await flagFolders());
      } catch {
        flags = all.map(() => ({ path: null, file: '' }));
      }
      const flagOf = (i: number) => flags[i]?.path || flags[i]?.file || '';
      const safe = (s: string) => (s || '').replace(/[\\/:*?"<>|]+/g, '').trim();
      const full = (p: any) => [p.sponsor || '', p.gamertag || ''].filter(Boolean).join(' ');
      folderCache.clear();
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const fsMod = require('fs') as typeof import('fs');
      const defaultPlate = (name: string) => {
        const f = require('path').join(GRAPHICS_ASSETS, 'plates', name);
        return fsMod.existsSync(f) ? f : '';
      };
      const qualifiedPlate = (data.qualifiedPlate || '').trim() || defaultPlate('qualified.png');
      const normalPlate = (data.normalPlate || '').trim() || defaultPlate('normal.png');
      const charImg = (p: any) => characterImageFile(data.gameName || '', p.character || '', 'leaderboard') || p.characterImagePath || '';
      const aqImg = (p: any) => characterImageFile(data.gameName || '', p.character || '', 'autoQualifier') || p.characterImagePath || '';
      const logo = (event: string) => {
        if (!event) return '';
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const path = require('path') as typeof import('path');
        return path.join(GRAPHICS_ASSETS, 'event logos', `${safe(event)}.png`);
      };

      const headers: string[] = ['Circuit', 'Game', 'Updated'];
      const row: string[] = [circuitName, data.gameName || '', new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })];

      data.autoQualifiers.forEach((p, i) => {
        const k = `AQ${i + 1}_`;
        headers.push(`${k}Name`, `${k}Sponsor`, `${k}FullName`, `${k}Character`, `${k}CharacterImage`, `${k}Country`, `${k}Flag`, `${k}Event`, `${k}EventLogo`);
        row.push(
          p.gamertag || '', p.sponsor || '', full(p), p.character || '', aqImg(p),
          p.country || '', flagOf(i), p.qualifiedAt || '', logo(p.qualifiedAt || '')
        );
      });

      // Ranks among the players on this graphic; ties share a rank.
      const offset = data.autoQualifiers.length;
      let lastPoints: number | null = null;
      let lastRank = 0;
      data.standings.forEach((p, i) => {
        const pts = p.totalPoints || 0;
        const rank = pts === lastPoints ? lastRank : i + 1;
        lastPoints = pts;
        lastRank = rank;
        const k = `P${String(i + 1).padStart(2, '0')}_`;
        const status = p.autoQualified ? 'Qualified' : p.regionalLeader ? 'Region lead' : '';
        headers.push(
          `${k}Rank`, `${k}Name`, `${k}Sponsor`, `${k}FullName`, `${k}Points`, `${k}PointsText`,
          `${k}Character`, `${k}CharacterImage`, `${k}Country`, `${k}Flag`, `${k}Region`, `${k}Status`, `${k}Plate`
        );
        row.push(
          `${rank}${getOrdinalSuffix(rank)}`, p.gamertag || '', p.sponsor || '', full(p), String(pts), `${pts} PTS`,
          p.character || '', charImg(p), p.country || '', flagOf(offset + i), p.region || '',
          status, (p.autoQualified ? qualifiedPlate : normalPlate) || ''
        );
      });

      const csvContent = [headers, row].map((r) => r.map(csvCell).join(',')).join('\n');
      const fileName = `${circuitName.replace(/[^a-zA-Z0-9]/g, '_')}_graphic_${new Date().toISOString().split('T')[0]}.csv`;
      return { success: true, data: '\uFEFF' + csvContent, fileName };
    } catch (error) {
      return { success: false, data: '', fileName: '', message: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async exportLeaderboardData(circuitId: number, players: any[]): Promise<{ success: boolean; data: string; fileName: string }> {
    try {
      const circuit = await this.getById(circuitId);
      const circuitName = circuit?.name || 'circuit';

      const headers = ['Rank', 'Sponsor', 'Player', 'Character', 'Character Image Path', 'Points', 'Auto-Qualified', 'Country', 'Region'];
      const rows = players.map((p: any) => {
        let rankDisplay = p.displayRank || '';
        if (!rankDisplay) {
          if (p.autoQualified) {
            rankDisplay = 'Qualified';
          } else if (p.rank) {
            rankDisplay = `${p.rank}${getOrdinalSuffix(p.rank)}`;
          } else {
            rankDisplay = '';
          }
        }

        return [
          rankDisplay,
          p.sponsor || p.prefix || '',
          p.gamertag || '',
          p.character || '',
          p.characterImagePath || '',
          `${p.totalPoints || 0} pts`,
          p.autoQualified ? 'Yes' : 'No',
          p.country || '',
          p.region || '',
        ];
      });

      const csvContent = [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');

      const data = '\uFEFF' + csvContent;
      const fileName = `${circuitName.replace(/[^a-zA-Z0-9]/g, '_')}_leaderboard_${new Date().toISOString().split('T')[0]}.csv`;

      return { success: true, data, fileName };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return { success: false, data: '', fileName: '' };
    }
  }

  async createCustomEvent(data: {
    circuit_id: number;
    tournament_name: string;
    event_name: string;
    game_id: number;
    start_at: number;
    tier_name: string;
    region?: string;
    players: { discriminator: string; gamertag: string; placement: number }[];
    source_url?: string;
    max_placements?: number;
  }): Promise<{ success: boolean; message: string; eventId?: number }> {
    try {
      return await this.transaction(async () => {
        // Custom rows use negative IDs so they can never collide with start.gg IDs.
        const minT = await this.queryOne<{ m: number | null }>('SELECT MIN(tournament_id) AS m FROM tournaments');
        const minE = await this.queryOne<{ m: number | null }>('SELECT MIN(event_id) AS m FROM events');
        const newTournamentId = Math.min(0, minT?.m ?? 0) - 1;
        const newEventId = Math.min(0, minE?.m ?? 0) - 1;
        await this.run(
          `INSERT INTO tournaments 
           (tournament_id, name, slug, start_at, is_online, num_attendees, url, is_custom, source_url)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newTournamentId,
            data.tournament_name,
            `custom_${Date.now()}`,
            data.start_at,
            1,
            data.players.length,
            data.source_url || '',
            1,
            data.source_url || null,
          ]
        );
        const tournamentId = newTournamentId;

        await this.run(
          `INSERT INTO events 
           (event_id, tournament_id, name, game_id, num_entrants, start_at, is_online, standings_imported, is_custom)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newEventId,
            tournamentId,
            data.event_name,
            data.game_id,
            data.players.length,
            data.start_at,
            1,
            // A placeholder (no standings yet) isn't marked as imported, so it counts as still to come.
            data.players.length ? 1 : 0,
            1,
          ]
        );
        const eventId = newEventId;

        for (const player of data.players) {
          const existingPlayer = await this.queryOne(
            'SELECT discriminator FROM players WHERE discriminator = ?',
            [player.discriminator]
          );
          if (!existingPlayer) {
            await this.run(
              `INSERT INTO players (discriminator, gamertag, last_synced) VALUES (?, ?, ?)`,
              [player.discriminator, player.gamertag, Math.floor(Date.now() / 1000)]
            );
          }

          await this.run(
            `INSERT OR REPLACE INTO player_results (discriminator, event_id, placement, entrants, date)
             VALUES (?, ?, ?, ?, ?)`,
            [
              player.discriminator,
              eventId,
              player.placement,
              data.players.length,
              data.start_at
            ]
          );
        }

        await this.addEventToCircuit({
          circuit_id: data.circuit_id,
          event_id: eventId,
          tier_name: data.tier_name,
          region: data.region,
        });

        return {
          success: true,
          message: data.players.length ? `Custom event "${data.event_name}" created with ${data.players.length} players` : `Placeholder "${data.event_name}" created`,
          eventId
        };
      });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      console.error('Error creating custom event:', error);
      return { success: false, message: errorMessage };
    }
  }
}