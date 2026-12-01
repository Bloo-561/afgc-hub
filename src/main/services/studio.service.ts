// src/main/services/studio.service.ts
//
// Graphics studio (Top 8 Matchups, Top 8 Results, Leaderboards): event
// details, logos and character art as pictures for the renderer, the Top 8
// players for an event (no bracket screen needed), character teams saved on
// players, the theme fonts for the PNG, remembered choices, and saving the
// images.
import fs from 'fs';
import path from 'path';
import { app, BrowserWindow, dialog, nativeImage } from 'electron';
import { db } from '../db/database';
import { log } from '../logger';
import { CircuitService, artAlternates, artIndexes, artVariantLabel, artVariants, characterBaseName, characterFolder, defaultArtIndex, characterImageFile, circuitLogoFile, forgetArtFolders, FULL_ART_RE, GRAPHICS_ASSETS } from './circuit.service';
import { gameLogo, regionLabel, tournamentLogo } from './graphics.service';
import { lookupFlags } from './flags';
import { flagFolders } from '../ipc/top8';
import { imageDataUrl } from './upcoming.service';
import { EVENTS_EXPORTS, eventFolder, LEADERBOARD_EXPORTS, leaderboardFolder, rankingsFolder } from './exports';
import { rankingsService } from '../rating/rankings.service';
import { tourPulse } from './tour-pulse';
import { seedEvent } from './import.service';
import { Top8Service } from './top8.service';
import type {
  StudioRankings,
  StudioPreview,
  StudioArt,
  StudioAssetRequest,
  StudioContext,
  StudioExportPage,
  StudioKind,
  StudioLeaderboard,
  StudioLeaderRow,
  StudioLook,
  StudioPrefs,
  StudioRosterEntry,
  StudioSlot,
  StudioThemeId,
  StudioTop8,
  StudioTop8Player,
  StudioTour,
} from '../../shared/studio';

const ROOT = path.dirname(GRAPHICS_ASSETS); // ...\Pictures\AFGC 2026 v2
const FONT_DIR = path.join(ROOT, 'Font');
export const STUDIO_EXPORTS = path.join(ROOT, 'Exports', 'App Graphics');
const KIND_FOLDER: Record<StudioKind, string> = { matchups: 'Top 8 Matchups', results: 'Top 8 Results', champion: 'Champion', leaderboard: 'Leaderboards' };

const AFGC_LOGO = path.join(GRAPHICS_ASSETS, 'afgcnews', 'Untitled-1.png');
const TEXTURE = path.join(GRAPHICS_ASSETS, 'backgrounds', 'bg_l_structure.png');
/** Pictures some themes are built on (your own graphics' backgrounds). */
const THEME_ART: Partial<Record<StudioThemeId, string>> = {
  awtrank: path.join(GRAPHICS_ASSETS, 'backgrounds', 'header_bg.jpg'),
  probend: path.join(GRAPHICS_ASSETS, 'backgrounds', 'Pro Bending pattern.png'),
};
const THEME_IDS: StudioThemeId[] = ['afgc', 'gbvs', 'gbvsbars', 'awt', 'awtrank', 'tokon', 'tokonpaper', 'evo', 'probend'];

const DEFAULT_PREFS: StudioPrefs = { theme: '', accent: '', background: '', backgroundOpacity: 0.35, title: '', layout: '' };

/* ───────────── small helpers ───────────── */

async function readJson<T>(key: string): Promise<T | null> {
  const row = await db.get<{ value: string }>(`SELECT value FROM config WHERE key = ?`, [`studio.${key}`]).catch(() => undefined);
  if (!row) return null;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return null;
  }
}

async function writeJson(key: string, value: unknown) {
  await db.run(`INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)`, [`studio.${key}`, JSON.stringify(value)]);
}

function ordinal(n: number): string {
  const v = n % 100;
  const s = v >= 11 && v <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] || 'th';
  return `${n}${s}`;
}

/** "@@resil" / "resil" → "@resil". */
const handle = (s: string | null | undefined) => {
  const v = String(s || '').trim().replace(/^@+/, '');
  return v ? `@${v}` : '';
};

/** True when a logo is white or very light (the light themes draw it in ink). */
const lightCache = new Map<string, { mtime: number; light: boolean }>();
export function isLightLogo(file: string): boolean {
  if (!file || !/\.(png|jpe?g)$/i.test(file)) return false;
  try {
    const st = fs.statSync(file);
    const hit = lightCache.get(file);
    if (hit && hit.mtime === st.mtimeMs) return hit.light;
    let img = nativeImage.createFromPath(file);
    if (img.isEmpty()) return false;
    if (img.getSize().width > 240) img = img.resize({ width: 240 });
    const { width, height } = img.getSize();
    const bmp = img.toBitmap(); // BGRA
    let n = 0;
    let lum = 0;
    let sat = 0;
    for (let i = 0; i < width * height; i += 2) {
      if (bmp[i * 4 + 3] < 128) continue;
      const b = bmp[i * 4];
      const g = bmp[i * 4 + 1];
      const r = bmp[i * 4 + 2];
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      lum += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      sat += mx ? (mx - mn) / mx : 0;
      n++;
    }
    const light = n > 0 && lum / n > 0.78 && sat / n < 0.25;
    lightCache.set(file, { mtime: st.mtimeMs, light });
    return light;
  } catch {
    return false;
  }
}

/* ───────────── tours and themes ───────────── */

function tourFromCircuit(name: string): StudioTour {
  if (/gbvs|granblue/i.test(name)) return 'gbvs';
  if (/t[oō]kon|marvel/i.test(name)) return 'tokon';
  if (/arc world tour|\bawt\b/i.test(name)) return 'awt';
  if (/pro.?bending/i.test(name)) return 'probend';
  return '';
}

/** The theme you last used for this tour, else the tour's own, else EVO / AFGC. */
async function themeFor(tour: StudioTour, isEvo: boolean): Promise<StudioThemeId> {
  if (tour) {
    const mem = await readJson<{ theme: StudioThemeId }>(`tourTheme.${tour}`);
    if (mem?.theme && THEME_IDS.includes(mem.theme)) return mem.theme;
    return tour;
  }
  if (isEvo) return 'evo';
  return 'afgc';
}

/** Remembers the theme you picked for a tour, so its next events start with it. */
export async function saveTourTheme(tour: string, theme: string): Promise<void> {
  if (!['gbvs', 'awt', 'tokon', 'probend'].includes(tour) || !THEME_IDS.includes(theme as StudioThemeId)) return;
  await writeJson(`tourTheme.${tour}`, { theme });
}

/** What qualifying gets you, for legends ("ARC WORLD TOUR FINALS"). */
function finalsFor(tour: StudioTour, circuitName: string, padEvent?: string | null): string {
  if (tour === 'awt' || tour === 'tokon') return 'ARC WORLD TOUR FINALS';
  if (tour === 'gbvs') return 'GBVS CYGAMES CUP';
  // Its finals are at CEO 2027, but the top line names the finals themselves (the CEO card stays).
  if (tour === 'probend') return 'PRO BENDING CIRCUIT FINALS';
  if (padEvent) return padEvent.toUpperCase();
  const base = circuitName.replace(/\d[\d/\-–]*/g, ' ').replace(/\s+/g, ' ').trim();
  return base ? `${base.toUpperCase()} FINALS` : '';
}

/* ───────────── remembered choices ───────────── */

async function readPrefs(key: string): Promise<StudioPrefs> {
  const saved = await readJson<Partial<StudioPrefs>>(key);
  return { ...DEFAULT_PREFS, ...(saved || {}), ...(saved ? {} : { fresh: true }) };
}

export async function saveStudioPrefs(key: string, prefs: StudioPrefs): Promise<void> {
  const { fresh: _fresh, ...keep } = { ...DEFAULT_PREFS, ...prefs };
  await writeJson(key, keep);
}

/* ───────────── saved looks (per graphic) ───────────── */

const LOOK_KINDS = ['matchups', 'results', 'leaderboard'];

/** Your saved looks for a graphic kind, by name. */
export async function studioLooks(kind: string): Promise<StudioLook[]> {
  if (!LOOK_KINDS.includes(kind)) return [];
  return ((await readJson<StudioLook[]>(`looks.${kind}`)) || []).sort((a, b) => a.name.localeCompare(b.name));
}

/** Saves a look (a look with the same name is replaced). Marking it default unmarks the others. */
export async function saveStudioLook(kind: string, look: { name: string; prefs: Partial<StudioPrefs>; default?: boolean }): Promise<StudioLook[]> {
  if (!LOOK_KINDS.includes(kind)) throw new Error('Unknown graphic');
  const name = String(look?.name || '').trim().slice(0, 60);
  if (!name) throw new Error('Give the look a name.');
  const { fresh: _fresh, ...prefs } = look.prefs || {};
  let list = (await studioLooks(kind)).filter((l) => l.name.toLowerCase() !== name.toLowerCase());
  if (look.default) list = list.map((l) => ({ ...l, default: false }));
  list.push({ name, prefs, default: !!look.default, updated: Date.now() });
  await writeJson(`looks.${kind}`, list);
  return studioLooks(kind);
}

export async function setDefaultStudioLook(kind: string, name: string | null): Promise<StudioLook[]> {
  const list = (await studioLooks(kind)).map((l) => ({ ...l, default: !!name && l.name === name }));
  await writeJson(`looks.${kind}`, list);
  return list;
}

export async function deleteStudioLook(kind: string, name: string): Promise<StudioLook[]> {
  const list = (await studioLooks(kind)).filter((l) => l.name !== name);
  await writeJson(`looks.${kind}`, list);
  return list;
}

/* ───────────── Top 8 context ───────────── */

function dateAtVenue(startAt: number, timezone?: string | null): string {
  const fmt: Intl.DateTimeFormatOptions = { month: 'long', day: 'numeric', year: 'numeric' };
  const d = new Date(startAt * 1000);
  if (timezone) {
    try {
      return d.toLocaleDateString('en-US', { ...fmt, timeZone: timezone });
    } catch {
      /* unknown zone name: your PC's zone */
    }
  }
  return d.toLocaleDateString('en-US', fmt);
}

export async function studioContext(eventId: number | null, tournament: string, gameName: string): Promise<StudioContext> {
  const ev = eventId
    ? await db.get<{ start_at: number; num_entrants: number; abbr: string | null; gname: string | null; tname: string; main_name: string | null; timezone: string | null }>(
        `SELECT COALESCE(t.start_at, e.start_at, 0) AS start_at, e.num_entrants, g.abbr, g.name AS gname, t.name AS tname, pt.name AS main_name, t.timezone
         FROM events e JOIN tournaments t ON t.tournament_id = e.tournament_id LEFT JOIN tournaments pt ON pt.tournament_id = t.parent_id
         LEFT JOIN games g ON g.startgg_id = e.game_id WHERE e.event_id = ?`,
        [eventId]
      )
    : undefined;
  const links = eventId
    ? await db
        .all<{ name: string; tier_name: string | null; logo_file: string | null }>(
          `SELECT c.name, ct.tier_name, c.logo_file FROM circuit_tournaments ct JOIN circuits c ON c.id = ct.circuit_id WHERE ct.event_id = ? ORDER BY COALESCE(c.archived, 0), c.id DESC`,
          [eventId]
        )
        .catch(() => [])
    : [];
  let tour: StudioTour = '';
  let tier = '';
  let tourFile = '';
  // The first circuit the event counts for that is a known tour or has a logo of its own.
  for (const l of links) {
    const t = tourFromCircuit(l.name);
    const f = circuitLogoFile(l);
    if (t || f) {
      tour = t;
      tier = l.tier_name || '';
      tourFile = f;
      break;
    }
  }
  // Side events are billed under their main tournament (its name and logo).
  const tname = ev?.main_name || tournament || ev?.tname || '';
  const isEvo = /\bevo\b/i.test(tname);
  const prefs = await readPrefs(`event.${eventId || tname}`);
  const tLogo = tournamentLogo(tname);
  const gLogo = gameLogo(ev?.abbr);
  return {
    tournament: tname,
    game: gameName || ev?.gname || '',
    gameShort: (ev?.abbr || '').toUpperCase(),
    // The date where the event is (a Saturday in Tokyo isn't Friday because your PC is in New York).
    date: ev?.start_at ? dateAtVenue(ev.start_at, ev.timezone) : '',
    entrants: ev?.num_entrants || 0,
    tour,
    tier,
    isEvo,
    suggestedTheme: await themeFor(tour, isEvo),
    tournamentLogo: imageDataUrl(tLogo, 700),
    gameLogo: imageDataUrl(gLogo, 700),
    tourLogo: tourFile ? imageDataUrl(tourFile, 400) : '',
    afgcLogo: imageDataUrl(AFGC_LOGO, 600),
    logoLight: { tournament: isLightLogo(tLogo), game: isLightLogo(gLogo), tour: tourFile ? isLightLogo(tourFile) : false },
    texture: imageDataUrl(TEXTURE, 1920),
    prefs,
  };
}

/** The theme's own picture (e.g. your AWT waves), '' when it has none. */
export function studioThemeArt(theme: StudioThemeId): string {
  const f = THEME_ART[theme];
  return f ? imageDataUrl(f, 1920, false) : '';
}

/* ───────────── pictures ───────────── */

const CHAR_DIR = path.join(GRAPHICS_ASSETS, 'character images');
const FACES = path.join(CHAR_DIR, 'faces.json');
let facesCache: { mtime: number; data: Record<string, any> } | null = null;

/** Where each character's face is in its full art (Assets\character images\faces.json). */
function faces(): Record<string, any> {
  try {
    const st = fs.statSync(FACES);
    if (!facesCache || facesCache.mtime !== st.mtimeMs) facesCache = { mtime: st.mtimeMs, data: JSON.parse(fs.readFileSync(FACES, 'utf8')) };
    return facesCache.data;
  } catch {
    return {};
  }
}

/* ───────────── your crops ───────────── */

/**
 * Crops exported from the Affinity crop templates (Desktop\AFGC Crop Templates), copied into
 * Assets\character images v2\<game>\framed WxH\. Used when you have no crop of your own.
 */
export const CROPS_V2_DIR = path.join(GRAPHICS_ASSETS, 'character images v2');
/** The Affinity crop templates (one .af per character) and their Export folder. */
export const CROP_TEMPLATES_DIR = path.join(require('os').homedir(), 'Desktop', 'AFGC Crop Templates');

type CropFolder = { name: string; w: number; h: number; dir: string; v2: boolean };

/** "framed WxH" (or "WxH") folders directly inside `base`. */
function sizeFolders(base: string, v2: boolean): CropFolder[] {
  try {
    return fs
      .readdirSync(base, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => ({ name: d.name, m: /^(?:framed\s*)?(\d+)\s*x\s*(\d+)$/i.exec(d.name.trim()) }))
      .filter((d) => d.m)
      .map((d) => ({ name: d.name, w: Number(d.m![1]), h: Number(d.m![2]), dir: path.join(base, d.name), v2 }))
      .filter((d) => d.w > 0 && d.h > 0);
  } catch {
    return [];
  }
}

/**
 * "framed 436x218" (or "436x218") folders: yours in the game's character images folder first,
 * then the template crops in character images v2. Read fresh: you may add one while the app is open.
 */
function cropFolders(gameName: string): CropFolder[] {
  const dir = characterFolder(gameName);
  if (!dir) return [];
  return [...sizeFolders(dir, false), ...sizeFolders(path.join(CROPS_V2_DIR, path.basename(dir)), true)];
}

const sizeMem = new Map<string, { mtime: number; w: number; h: number }>();

/** A picture's size in pixels (PNG header, or decoded for other types). */
function pixelSize(file: string): { w: number; h: number } {
  try {
    const st = fs.statSync(file);
    const hit = sizeMem.get(file);
    if (hit && hit.mtime === st.mtimeMs) return hit;
    let w = 0;
    let h = 0;
    const fd = fs.openSync(file, 'r');
    try {
      const b = Buffer.alloc(24);
      fs.readSync(fd, b, 0, 24, 0);
      if (b.readUInt32BE(0) === 0x89504e47) {
        w = b.readUInt32BE(16);
        h = b.readUInt32BE(20);
      }
    } finally {
      fs.closeSync(fd);
    }
    if (!w || !h) ({ width: w, height: h } = nativeImage.createFromPath(file).getSize());
    const v = { mtime: st.mtimeMs, w, h };
    sizeMem.set(file, v);
    return v;
  } catch {
    return { w: 0, h: 0 };
  }
}

/**
 * Your crops of a character for the box sizes a graphic draws: a folder named for the size
 * (within 2 px) first, otherwise a folder of the same shape (the next size up, else the
 * biggest below) whose picture is at least about 3/4 of the box, so nothing gets blown up.
 * Each picture is sent once, with the sizes it fills.
 */
function cropsFor(game: string, character: string, sizes: string[], folders: CropFolder[]): Array<{ url: string; sizes: string[] }> {
  if (!sizes.length || !folders.length || !character) return [];
  const inFolder = new Map<string, string>();
  // The template crops are named like the full art, in the same subfolder ("Standing\Hulk_Standing.png").
  const full = characterImageFile(game, character);
  const rel = full ? path.relative(characterFolder(game), full) : '';
  const lookup = (f: CropFolder) => {
    if (!f.v2) return characterImageFile(game, character, f.name) || '';
    const file = rel ? path.join(f.dir, rel) : '';
    return file && fs.existsSync(file) ? file : '';
  };
  const fileIn = (f: CropFolder) => {
    if (!inFolder.has(f.dir)) inFolder.set(f.dir, lookup(f));
    return inFolder.get(f.dir) || '';
  };
  const byFile = new Map<string, string[]>();
  for (const key of sizes) {
    const m = /^(\d+)x(\d+)$/.exec(key);
    if (!m) continue;
    const w = Number(m[1]);
    const h = Number(m[2]);
    let pick = folders.find((f) => Math.abs(f.w - w) <= 2 && Math.abs(f.h - h) <= 2 && fileIn(f));
    if (!pick) {
      const shape = w / h;
      pick = folders
        .filter((f) => Math.abs(Math.log(f.w / f.h / shape)) <= 0.08 && fileIn(f))
        .filter((f) => {
          const px = pixelSize(fileIn(f));
          return px.w >= w * 0.75 && px.h >= h * 0.75;
        })
        // the folder made for the next size up (it only gets smaller), else the biggest one below
        .sort((a, b) => {
          const up = (f: { w: number }) => (f.w >= w - 2 ? 0 : 1);
          // ...and your own crop before a template crop of the same size
          return up(a) - up(b) || (up(a) === 0 ? a.w - b.w : b.w - a.w) || Number(a.v2) - Number(b.v2);
        })[0];
    }
    if (!pick) continue;
    const file = fileIn(pick);
    byFile.set(file, [...(byFile.get(file) || []), key]);
  }
  const out: Array<{ url: string; sizes: string[] }> = [];
  for (const [file, list] of byFile) {
    const url = imageDataUrl(file, 1000, false);
    if (url) out.push({ url, sizes: list });
  }
  return out;
}

export async function studioAssets(reqs: StudioAssetRequest[]): Promise<Record<string, StudioArt>> {
  const out: Record<string, StudioArt> = {};
  const flagReqs = reqs.filter((r) => r.kind === 'flag');
  let flags: string[] = [];
  if (flagReqs.length) {
    try {
      flags = lookupFlags(flagReqs.map((r) => r.country || ''), await flagFolders()).map((f) => f.path || '');
    } catch {
      flags = [];
    }
  }
  flagReqs.forEach((r, i) => (out[r.key] = { url: flags[i] ? imageDataUrl(flags[i], 160) : '' }));
  const map = faces();
  const folders = new Map<string, CropFolder[]>();
  const foldersFor = (game: string) => {
    if (!folders.has(game)) folders.set(game, cropFolders(game));
    return folders.get(game) || [];
  };
  for (const r of reqs) {
    if (r.kind === 'character') {
      // A frame folder of your own (e.g. gbvsr\520x60 for the leaderboard) wins; otherwise the
      // full art, framed on the face by the graphic.
      const framed = r.frame ? characterImageFile(r.game || '', r.character || '', r.frame) : '';
      const full = characterImageFile(r.game || '', r.character || '');
      const fullRel = full ? path.relative(CHAR_DIR, full).split(path.sep).join('/') : '';
      // One rule: art that has a face is framed by its face, everywhere. Crop folders (your own
      // frame folders and the template crops) are only for art with no face at all.
      const hasFace = Array.isArray(map[fullRel]?.face);
      const own = framed && framed !== full && !hasFace ? framed : '';
      if (own) {
        out[r.key] = { url: imageDataUrl(own, 900) };
        continue;
      }
      if (!full) {
        out[r.key] = { url: '' };
        continue;
      }
      const rel = path.relative(CHAR_DIR, full).split(path.sep).join('/');
      const f = map[rel];
      const usable = f?.face ? [] : foldersFor(r.game || '');
      const crops = r.crops?.length ? cropsFor(r.game || '', r.character || '', r.crops, usable) : [];
      out[r.key] = f
        ? { url: imageDataUrl(full, r.small ? 640 : 1600, false), face: f.face, nudge: f.nudge, frames: f.manual ? undefined : f.frames, aspect: f.aspect, rel }
        : { url: imageDataUrl(full, r.small ? 640 : 1600), rel };
      if (crops.length) out[r.key].crops = crops;
    } else if (r.kind === 'file') {
      out[r.key] = { url: r.path ? imageDataUrl(r.path, 1920) : '' };
    }
  }
  return out;
}

/* ───────────── character picker ───────────── */

const iconMem = new Map<string, string>();

/** A small square of the character's face (cached in your app data folder). */
function faceIcon(full: string, rel: string): string {
  const hit = iconMem.get(full);
  if (hit !== undefined) return hit;
  let url = '';
  try {
    const dir = path.join(app.getPath('userData'), 'studio-icons');
    const cache = path.join(dir, `${rel.replace(/[\\/:*?"<>|]/g, '_')}.png`);
    const src = fs.statSync(full);
    if (fs.existsSync(cache) && fs.statSync(cache).mtimeMs >= src.mtimeMs) url = nativeImage.createFromPath(cache).toDataURL();
    else {
      const img = nativeImage.createFromPath(full);
      if (!img.isEmpty()) {
        const { width, height } = img.getSize();
        const f = faces()[rel];
        let box = { x: 0, y: 0, width: Math.min(width, height), height: Math.min(width, height) };
        if (f?.face) {
          const [fx, fy, fw, fh] = f.face as [number, number, number, number];
          const side = Math.round(Math.min(width, height, Math.max(fw * width, fh * height) * 1.7));
          const cx = (fx + fw / 2) * width;
          const cy = (fy + fh * 0.55) * height;
          box = {
            x: Math.round(Math.max(0, Math.min(width - side, cx - side / 2))),
            y: Math.round(Math.max(0, Math.min(height - side, cy - side / 2))),
            width: side,
            height: side,
          };
        }
        const icon = img.crop(box).resize({ width: 96, height: 96, quality: 'best' });
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(cache, icon.toPNG());
        url = icon.toDataURL();
      }
    }
  } catch (err) {
    log(`Studio: no face icon for ${full}: ${(err as Error)?.message || err}`);
  }
  iconMem.set(full, url);
  return url;
}

/** "<Name> (2)" for the character's file_<Name>_1.png, shown as "Name · background" / "Name · costume 2". */
function variantEntry(full: string, name: string, v: number, seen: Set<string>): StudioRosterEntry {
  const alt = full.replace(/_\d\.png$/i, `_${v}.png`);
  seen.add(alt);
  const tag = artVariantLabel(alt);
  return { name: `${name} (${v + 1})`, label: tag ? `${name} · ${tag}` : name, icon: faceIcon(alt, path.relative(CHAR_DIR, alt).split(path.sep).join('/')), hasArt: true };
}
/** Tokon's action poses (Action\\<Name>_Fighting.png): picks of their own, "<Name> (2)". */
function actionEntries(full: string, name: string, seen: Set<string>): StudioRosterEntry[] {
  return artAlternates(full)
    .slice(1)
    .map((alt, k) => {
      seen.add(alt);
      const tag = artVariantLabel(alt);
      return { name: `${name} (${k + 2})`, label: `${name} · ${tag}`, icon: faceIcon(alt, path.relative(CHAR_DIR, alt).split(path.sep).join('/')), hasArt: true };
    });
}
/** How a pick shows in the app: "Aang", "Aang · background", "Beatrix · costume 2". */
export function artDisplayName(gameName: string, name: string): string {
  const base = characterBaseName(name);
  const full = characterImageFile(gameName, name);
  const tag = full ? artVariantLabel(full) : '';
  return tag ? `${base} · ${tag}` : base;
}
/**
 * "full_Sol_0" gives "Sol"; "file_Aang_1" gives "Aang (2)". When the file is given and the character
 * has several pictures, every picture is named by its number ("Aang (1)" = file_Aang_0), because
 * plain "Aang" means the default picture.
 */
const artName = (stem: string, file?: string) => {
  const base = stem.replace(/^(?:full|file)_/i, '').replace(/_standing$/i, '');
  const vm = /_(\d)$/.exec(base);
  const name = (vm ? base.slice(0, -2) : base).replace(/_/g, ' ');
  if (vm && file && artIndexes(file).length > 1) return `${name} (${Number(vm[1]) + 1})`;
  return vm && vm[1] !== '0' ? `${name} (${Number(vm[1]) + 1})` : name;
};

/** Every character of a game, with a face picture where the art exists. */
export async function studioRoster(gameId: number | null, gameName: string): Promise<StudioRosterEntry[]> {
  const rows = gameId
    ? await db.all<{ name: string }>(`SELECT name FROM characters WHERE game_id = ? ORDER BY name`, [gameId]).catch(() => [])
    : await db.all<{ name: string }>(`SELECT c.name FROM characters c JOIN games g ON g.startgg_id = c.game_id WHERE g.name = ? ORDER BY c.name`, [gameName]).catch(() => []);
  const out: StudioRosterEntry[] = [];
  const seen = new Set<string>();
  let firstFull = '';
  for (const r of rows) {
    const full = characterImageFile(gameName, r.name);
    const rel = full ? path.relative(CHAR_DIR, full).split(path.sep).join('/') : '';
    if (full) {
      seen.add(full);
      firstFull = firstFull || full;
    }
    out.push({ name: r.name, label: r.name, icon: full ? faceIcon(full, rel) : '', hasArt: !!full });
    // Its other pictures (with a background, other costumes): picks of their own, "<Name> (2)".
    if (full) for (const v of artVariants(full)) out.push(variantEntry(full, r.name, v, seen));
    if (full) out.push(...actionEntries(full, r.name, seen));
  }
  // Art you have for characters the database doesn't list yet.
  // No characters in the database yet (a new game): the game's art folder itself.
  let folder = firstFull ? (!/[\\/]Standing[\\/]/i.test(firstFull) ? path.dirname(firstFull) : '') : characterFolder(gameName);
  // Some games keep the art one level down ("mbaacc\characters\full_Akiha_0.png").
  if (folder && !firstFull) {
    try {
      if (!fs.readdirSync(folder).some((f) => FULL_ART_RE.test(f)) && fs.existsSync(path.join(folder, 'characters'))) folder = path.join(folder, 'characters');
    } catch {
      /* no folder */
    }
  }
  if (folder) {
    try {
      for (const f of fs.readdirSync(folder)) {
        const m = FULL_ART_RE.exec(f);
        if (!m) continue;
        const first = path.join(folder, f);
        if (seen.has(first)) continue;
        const full = first.replace(/_0\.png$/i, `_${defaultArtIndex(first)}.png`);
        if (seen.has(full)) continue;
        seen.add(full);
        const name = m[1].replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
        out.push({ name, label: name, icon: faceIcon(full, path.relative(CHAR_DIR, full).split(path.sep).join('/')), hasArt: true });
        for (const v of artVariants(full)) out.push(variantEntry(full, name, v, seen));
      }
    } catch {
      /* no folder */
    }
  }
  // Tokon-style art ("Standing\\<Name>_Standing.png") for characters start.gg doesn't list yet.
  const base = characterFolder(gameName);
  if (base) {
    try {
      for (const f of fs.readdirSync(path.join(base, 'Standing'))) {
        const m = /^(.+?)_standing\.png$/i.exec(f);
        if (!m) continue;
        const full = path.join(base, 'Standing', f);
        if (seen.has(full)) continue;
        const name = m[1].replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');
        if (characterImageFile(gameName, name) !== full) continue;
        seen.add(full);
        out.push({ name, label: name, icon: faceIcon(full, path.relative(CHAR_DIR, full).split(path.sep).join('/')), hasArt: true });
        out.push(...actionEntries(full, name, seen));
      }
    } catch {
      /* no Standing folder */
    }
  }
  // Characters you added by hand (picker → Add a character).
  const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '');
  const have = new Set(out.map((e) => norm(e.name)));
  for (const name of await customCharacters(gameName)) {
    if (have.has(norm(name))) continue;
    have.add(norm(name));
    const full = characterImageFile(gameName, name);
    out.push({ name, label: name, icon: full ? faceIcon(full, path.relative(CHAR_DIR, full).split(path.sep).join('/')) : '', hasArt: !!full });
  }
  return out.sort((a, b) => (a.label || a.name).localeCompare(b.label || b.name));
}

async function customCharacters(gameName: string): Promise<string[]> {
  const row = await db.get<{ value: string }>(`SELECT value FROM config WHERE key = ?`, [`studio.customCharacters.${gameName}`]).catch(() => null);
  try {
    const list = JSON.parse(row?.value || '[]');
    return Array.isArray(list) ? list.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

/**
 * Adds a character that isn't on start.gg's list (yet) to a game's pickers, and optionally its
 * picture: you choose a file and it's copied into the game's art folder with the name the app
 * reads ("Standing\\<Name>_Standing.png" for Tokon, else "full_<Name>_0.png").
 */
export async function addCharacter(gameName: string, name: string, withPicture: boolean): Promise<{ name: string; picture: string; cancelled?: boolean }> {
  const clean = String(name || '').replace(/\s+/g, ' ').trim();
  if (!gameName) throw new Error('Pick the event first.');
  if (!clean || clean.length > 60 || /[\\/:*?"<>|]/.test(clean)) throw new Error('Type a character name (no \\ / : * ? " < > |).');
  let picture = '';
  if (withPicture) {
    const folder = characterFolder(gameName);
    if (!folder) throw new Error(`There's no character art folder for ${gameName}.`);
    const win = BrowserWindow.getFocusedWindow();
    const opts = { title: `Picture for ${clean}`, properties: ['openFile' as const], filters: [{ name: 'Pictures', extensions: ['png', 'webp', 'jpg', 'jpeg'] }] };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || !res.filePaths[0]) return { name: clean, picture: '', cancelled: true };
    const stem = clean.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const standing = fs.existsSync(path.join(folder, 'Standing'));
    const dest = standing ? path.join(folder, 'Standing', `${stem}_Standing.png`) : path.join(folder, `full_${stem}_0.png`);
    if (fs.existsSync(dest)) throw new Error(`${path.basename(dest)} is already there: rename or move it first.`);
    const src = res.filePaths[0];
    if (/\.png$/i.test(src)) fs.copyFileSync(src, dest);
    else {
      const img = nativeImage.createFromPath(src);
      if (img.isEmpty()) throw new Error("That picture couldn't be read.");
      fs.writeFileSync(dest, img.toPNG());
    }
    forgetArtFolders();
    picture = dest;
  }
  const list = await customCharacters(gameName);
  if (!list.some((n) => n.toLowerCase() === clean.toLowerCase())) list.push(clean);
  await db.run(`INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)`, [`studio.customCharacters.${gameName}`, JSON.stringify(list)]);
  return { name: clean, picture };
}

/** Saves a player's characters for a game (first = main), for every graphic and the Affinity files. */
export async function saveTeam(discriminator: string, gameId: number, characters: string[]): Promise<{ success: boolean }> {
  if (!discriminator || !gameId) return { success: false };
  const list = (characters || []).map((c) => String(c || '').trim()).filter(Boolean).slice(0, 4);
  await new CircuitService().setPlayerTeam(discriminator, gameId, list);
  const main = list[0] ? await db.get<{ id: number }>(`SELECT id FROM characters WHERE game_id = ? AND name = ? LIMIT 1`, [gameId, list[0]]) : undefined;
  await db.tx(async () => {
    await db.run(`DELETE FROM player_characters WHERE discriminator = ? AND game_id = ?`, [discriminator, gameId]);
    if (main) await db.run(`INSERT INTO player_characters (discriminator, game_id, character_id) VALUES (?, ?, ?)`, [discriminator, gameId, main.id]);
  });
  return { success: true };
}

/* ───────────── Top 8 players (no bracket screen) ───────────── */

/** A player as the Top 8 graphics show them: tag, sponsor, country, social and saved characters. */
export async function studioPlayer(discriminator: string, gameId: number | null): Promise<StudioTop8Player> {
  const p = await db.get<{ tag: string; prefix: string; country: string; twitter: string }>(
    `SELECT COALESCE(NULLIF(custom_gamertag, ''), gamertag, discriminator) AS tag,
            COALESCE(NULLIF(custom_prefix, ''), prefix, '') AS prefix,
            COALESCE(NULLIF(custom_country, ''), country, '') AS country,
            COALESCE(NULLIF(custom_twitter, ''), twitter, '') AS twitter
     FROM players WHERE discriminator = ?`,
    [discriminator]
  );
  const team = gameId ? await new CircuitService().getPlayerTeam(discriminator, gameId).catch(() => []) : [];
  return {
    discriminator,
    name: p?.tag || discriminator,
    sponsor: p?.prefix || '',
    social: handle(p?.twitter),
    country: p?.country || '',
    character: team[0] || '',
    characters: team,
  };
}

const emptyPlayer = (placement = ''): StudioTop8Player => ({ discriminator: '', name: '', sponsor: '', social: '', country: '', character: '', characters: [], placement });

/** Points per placement on the first tour this event counts for. */
async function pointsByPlacement(eventId: number): Promise<Record<string, number>> {
  const c = await db.get<{ id: number }>(`SELECT ct.circuit_id AS id FROM circuit_tournaments ct JOIN circuits c ON c.id = ct.circuit_id WHERE ct.event_id = ? ORDER BY COALESCE(c.archived, 0), c.display_order, c.id LIMIT 1`, [eventId]).catch(() => undefined);
  if (!c) return {};
  const rows = await new Top8Service().getPointsForEvent(c.id, eventId).catch(() => []);
  const out: Record<string, number> = {};
  for (const r of rows) out[String(r.placement).toLowerCase()] = Number(r.points) || 0;
  return out;
}

/**
 * The 8 players for an event's Top 8 graphic. Matchups come from the start.gg
 * bracket you pick (falling back to the standings: 1v4, 2v3, 5v7, 5v7);
 * results from the standings. Your edits are kept per event unless you ask
 * for a fresh copy.
 */
export async function studioTop8(eventId: number, mode: 'matchups' | 'results', phaseName = '', phaseGroup = '', refresh = false): Promise<StudioTop8> {
  const ev = await db.get<{ game_id: number | null; gname: string | null }>(`SELECT e.game_id, g.name AS gname FROM events e LEFT JOIN games g ON g.startgg_id = e.game_id WHERE e.event_id = ?`, [eventId]);
  const gameId = ev?.game_id ?? null;
  const gameName = ev?.gname || '';
  const top8 = new Top8Service();
  let entrants: Array<{ discriminator: string; gamertag: string }> = [];
  if (phaseName) {
    try {
      entrants = await top8.getPlayersForPhase(eventId, phaseName, phaseGroup);
    } catch {
      entrants = [];
    }
  }
  const key = `top8.${eventId}.${mode}`;
  const saved = refresh ? null : await readJson<{ players: StudioTop8Player[] }>(key);
  const kept = saved?.players?.length === 8 && saved.players.some((p) => p.discriminator || p.name) ? saved.players : null;
  let list: Array<{ discriminator: string; placement?: number } | null> = [];
  let source: StudioTop8['source'] = 'empty';
  let message = '';
  if (mode === 'matchups') {
    let slots: Array<{ discriminator: string } | null> | null = null;
    if (phaseName) {
      try {
        slots = await top8.getBracketSlots(eventId, phaseName, phaseGroup);
      } catch {
        slots = null;
      }
    }
    if (slots && slots.length === 8 && slots.every(Boolean)) {
      list = slots;
      source = 'bracket';
      message = `Placed from ${phaseName}${phaseGroup && phaseGroup !== '1' ? ` (pool ${phaseGroup})` : ''} on start.gg.`;
    } else {
      const st = await top8.getEventStandings(eventId).catch(() => []);
      if (st.length >= 8) {
        list = [0, 3, 1, 2, 4, 6, 5, 7].map((i) => st[i]);
        source = 'standings';
        message = "The start.gg bracket couldn't be read, so the sets are placed from the standings (1v4, 2v3, 5v7, 5v7). Swap anyone who's wrong.";
      } else message = 'No Top 8 bracket or standings for this event yet. Pick the players yourself.';
    }
  } else {
    const st = await top8.getEventStandings(eventId).catch(() => []);
    list = st.slice(0, 8);
    source = st.length ? 'standings' : 'empty';
    message = st.length >= 8 ? 'From the event standings.' : st.length ? `Only ${st.length} players have placements yet.` : 'No standings for this event yet. Import its results, or pick the players yourself.';
  }
  const points = mode === 'results' ? await pointsByPlacement(eventId) : {};
  const DEFAULT_PLACES = ['1st', '2nd', '3rd', '4th', '5th', '5th', '7th', '7th'];
  if (!refresh) {
    // Nothing is filled in: start.gg's Top 8 become the options in each slot's
    // "Pick the player" list (with everyone in the picked bracket), and you fill the blanks.
    const opts = new Map<string, string>();
    for (const it of list) {
      if (!it?.discriminator || opts.has(it.discriminator)) continue;
      const nm = (it as { gamertag?: string }).gamertag || (await studioPlayer(it.discriminator, null)).name;
      opts.set(it.discriminator, nm);
    }
    for (const e of entrants) if (!opts.has(e.discriminator)) opts.set(e.discriminator, e.gamertag);
    const blanks = (kept || DEFAULT_PLACES.map((pl) => emptyPlayer(mode === 'results' ? pl : ''))).map((p) => ({ ...p, points: points[String(p.placement || '').toLowerCase()] || 0 }));
    return {
      eventId,
      mode,
      source: kept ? 'saved' : 'empty',
      message: kept
        ? 'Your saved Top 8 for this event. “Fill from start.gg” starts over from start.gg.'
        : opts.size
        ? `Pick each player from the list (${list.filter(Boolean).length ? 'start.gg’s Top 8 are at the top' : 'everyone in this bracket'}), then their characters. “Fill from start.gg” fills it all in.`
        : 'No Top 8 or bracket on start.gg yet. Pick a bracket above, or type the players in with the pencil.',
      players: blanks,
      gameId,
      gameName,
      entrants: [...opts.entries()].map(([discriminator, gamertag]) => ({ discriminator, gamertag })),
      topOptions: list.filter((x): x is { discriminator: string } => !!x?.discriminator).map((x) => x.discriminator),
      pointsTable: points,
    };
  }
  const players: StudioTop8Player[] = [];
  for (let i = 0; i < 8; i++) {
    const it = list[i];
    const placement = mode === 'results' ? (it?.placement ? ordinal(Number(it.placement)) : DEFAULT_PLACES[i]) : '';
    if (!it?.discriminator) {
      players.push(emptyPlayer(placement));
      continue;
    }
    const p = await studioPlayer(it.discriminator, gameId);
    players.push({ ...p, placement, points: points[placement] || 0 });
  }
  return { eventId, mode, source, message, players, gameId, gameName, entrants, pointsTable: points };
}

export async function saveTop8(eventId: number, mode: 'matchups' | 'results', players: StudioTop8Player[]): Promise<void> {
  if (!eventId || !Array.isArray(players)) return;
  await writeJson(`top8.${eventId}.${mode}`, { players: players.slice(0, 8) });
}

/* ───────────── fonts for the PNG ───────────── */

const INTER: Array<[string, string, number, string?]> = [
  ['Inter', 'Inter/static/Inter_18pt-SemiBold.ttf', 600],
  ['Inter', 'Inter/static/Inter_18pt-Bold.ttf', 700],
  ['Inter', 'Inter/static/Inter_18pt-ExtraBold.ttf', 800],
];
const BEBAS: [string, string, number] = ['Bebas Neue', 'Bebas_Neue/BebasNeue-Regular.ttf', 400];
const OPEN: [string, string, number] = ['Open Sans', 'Open_Sans/OpenSans-Bold.ttf', 700];
const ANTON: [string, string, number] = ['Anton', 'Anton/Anton-Regular.ttf', 400];
const MONT800: [string, string, number] = ['Montserrat', 'Montserrat/static/Montserrat-ExtraBold.ttf', 800];

const FONT_FILES: Record<StudioThemeId, Array<[string, string, number, string?]>> = {
  afgc: [
    ['Montserrat', 'Montserrat/static/Montserrat-Black.ttf', 900],
    MONT800,
    ['Montserrat', 'Montserrat/static/Montserrat-Bold.ttf', 700],
    ['Montserrat', 'Montserrat/static/Montserrat-SemiBold.ttf', 600],
    ['Roboto Slab', 'Roboto_Slab/static/RobotoSlab-Bold.ttf', 700],
  ],
  gbvs: [['Marcellus', 'Marcellus-Regular.ttf', 400], ...INTER, MONT800],
  gbvsbars: [['Marcellus', 'Marcellus-Regular.ttf', 400], BEBAS, OPEN, ANTON],
  awt: [ANTON, ...INTER, MONT800],
  awtrank: [BEBAS, OPEN, ANTON, MONT800],
  tokon: [ANTON, ...INTER, MONT800],
  tokonpaper: [ANTON, BEBAS, OPEN, ['Inter', 'Inter/static/Inter_18pt-SemiBold.ttf', 600]],
  evo: [['Barlow Condensed', 'Barlow_Condensed/BarlowCondensed-ExtraBoldItalic.ttf', 800, 'italic'], ...INTER, MONT800],
  probend: [
    ['Montserrat', 'Montserrat/static/Montserrat-Black.ttf', 900],
    MONT800,
    ['Montserrat', 'Montserrat/static/Montserrat-Bold.ttf', 700],
  ],
};

const fontCache = new Map<string, string>();

export function studioFonts(theme: StudioThemeId): string {
  const hit = fontCache.get(theme);
  if (hit !== undefined) return hit;
  const parts: string[] = [];
  for (const [family, file, weight, style] of FONT_FILES[theme] || FONT_FILES.afgc) {
    const p = path.join(FONT_DIR, file);
    if (!fs.existsSync(p)) continue;
    const b64 = fs.readFileSync(p).toString('base64');
    parts.push(`@font-face{font-family:'${family}';src:url(data:font/ttf;base64,${b64}) format('truetype');font-weight:${weight};font-style:${style || 'normal'};}`);
  }
  const css = parts.join('\n');
  fontCache.set(theme, css);
  return css;
}

/** Theme fonts that aren't in the Font folder (so the user can be told). */
export function missingFonts(theme: StudioThemeId): string[] {
  return [...new Set((FONT_FILES[theme] || []).filter(([, file]) => !fs.existsSync(path.join(FONT_DIR, file))).map(([family]) => family))];
}

/* ───────────── leaderboards ───────────── */

export async function studioCircuits(): Promise<Array<{ id: number; name: string; game: string }>> {
  return db
    .all<{ id: number; name: string; game: string | null }>(
      `SELECT c.id, c.name, (SELECT g.name FROM circuit_games cg JOIN games g ON g.startgg_id = cg.game_id WHERE cg.circuit_id = c.id ORDER BY cg.display_order LIMIT 1) AS game
       FROM circuits c WHERE COALESCE(c.archived, 0) = 0 ORDER BY c.display_order, c.name`
    )
    .then((rows) => rows.map((r) => ({ id: r.id, name: r.name, game: r.game || '' })))
    .catch(() => []);
}

/* ───────────── world rankings graphic ───────────── */

/** A game's world (or one region's) top players as leaderboard rows, with their saved characters and last month's movement. */
export async function studioRankings(gameId: number, count = 10, region = ''): Promise<StudioRankings> {
  const game = await db.get<{ name: string; abbr: string | null }>('SELECT name, abbr FROM games WHERE startgg_id = ?', [gameId]);
  const page = await rankingsService.list({ gameId, region: region || undefined, page: 1, pageSize: Math.max(5, Math.min(60, count)) });
  const teams = new Map<string, string[]>();
  for (const r of await db.all<{ discriminator: string; name: string }>(
    `SELECT pc.discriminator, c.name FROM player_characters pc JOIN characters c ON c.id = pc.character_id WHERE pc.game_id = ?`,
    [gameId]
  ))
    if (!teams.has(r.discriminator)) teams.set(r.discriminator, [r.name]);
  for (const t of await db.all<{ discriminator: string; characters: string }>(`SELECT discriminator, characters FROM player_teams WHERE game_id = ?`, [gameId]).catch(() => [])) {
    try {
      const list = JSON.parse(t.characters);
      if (Array.isArray(list) && list.length) teams.set(t.discriminator, list.map(String));
    } catch {
      /* keep the main */
    }
  }
  const moves: StudioRankings['moves'] = {};
  const rows: StudioLeaderRow[] = page.rows
    .filter((r) => r.eligible)
    .map((r, i) => {
      const rank = (region ? r.regionRank : r.worldRank) || i + 1;
      if (!region && r.worldRank) {
        if (r.previousRank == null) moves[r.discriminator] = 'new';
        else if (r.previousRank !== r.worldRank) moves[r.discriminator] = r.previousRank - r.worldRank;
      }
      const chars = teams.get(r.discriminator) || [];
      return {
        discriminator: r.discriminator,
        rank,
        rankText: ordinal(rank).toUpperCase(),
        tied: false,
        name: r.gamertag || '',
        sponsor: r.prefix || '',
        country: r.country || r.homeCountry || '',
        region: regionLabel(r.region || ''),
        points: Math.round(r.score),
        character: chars[0] || '',
        characters: chars,
        status: '',
        note: '',
        events: r.eventsLastYear || 0,
        movement: '',
      } as StudioLeaderRow;
    });
  // No list from last month yet: nobody is "new", there's just nothing to compare with.
  if (Object.values(moves).every((m) => m === 'new')) for (const k of Object.keys(moves)) delete moves[k];
  const gLogo = gameLogo(game?.abbr);
  const at = new Date((page.computedAt || Math.floor(Date.now() / 1000)) * 1000);
  return {
    gameId,
    regions: Object.keys(page.regionCounts || {}).filter((r) => r && r !== 'Unknown' && page.regionCounts[r] > 0),
    game: game?.name || '',
    abbr: game?.abbr || '',
    region,
    rows,
    moves,
    month: at.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }).toUpperCase(),
    updated: at.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
    ranked: page.eligibleTotal || 0,
    suggestedTheme: await themeFor('', false),
    gameLogo: imageDataUrl(gLogo, 700),
    afgcLogo: imageDataUrl(AFGC_LOGO, 600),
    logoLight: { game: isLightLogo(gLogo), tour: false },
    texture: imageDataUrl(TEXTURE, 1920),
    prefs: await readPrefs(`rankings.${gameId}`),
  };
}

export async function studioLeaderboard(circuitId: number): Promise<StudioLeaderboard> {
  const circuits = new CircuitService();
  const circuit: any = await circuits.getById(circuitId);
  if (!circuit) throw new Error('Circuit not found');
  const game = await db.get<{ game_id: number; name: string; abbr: string | null }>(
    `SELECT cg.game_id, g.name, g.abbr FROM circuit_games cg JOIN games g ON g.startgg_id = cg.game_id WHERE cg.circuit_id = ? ORDER BY cg.display_order LIMIT 1`,
    [circuitId]
  );
  const gameName = game?.name || '';
  const limit = Number(circuit.qualification_limit) || 0;
  const separate = circuit.exclude_auto_qualified_from_points === 1;
  const standings = ((await circuits.getLeaderboard(circuitId)) as any[]) || [];

  // Saved characters: teams (up to 4, first = main) over the single saved main.
  const teams = new Map<string, string[]>();
  if (game) {
    const mains = await db.all<{ discriminator: string; name: string }>(
      `SELECT pc.discriminator, c.name FROM player_characters pc JOIN characters c ON c.id = pc.character_id WHERE pc.game_id = ?`,
      [game.game_id]
    );
    for (const r of mains) if (!teams.has(r.discriminator)) teams.set(r.discriminator, [r.name]);
    const rows = await db.all<{ discriminator: string; characters: string }>(`SELECT discriminator, characters FROM player_teams WHERE game_id = ?`, [game.game_id]).catch(() => []);
    for (const t of rows) {
      try {
        const list = JSON.parse(t.characters);
        if (Array.isArray(list) && list.length) teams.set(t.discriminator, list.filter(Boolean).slice(0, 4));
      } catch {
        /* ignore */
      }
    }
  }

  const tiedPoints = new Map<number, number>();
  for (const p of standings) tiedPoints.set(p.totalPoints || 0, (tiedPoints.get(p.totalPoints || 0) || 0) + 1);
  const toRow = (p: any, rank: number, status: StudioLeaderRow['status'], note: string, tieAware = true): StudioLeaderRow => {
    const chars = teams.get(p.discriminator) || [];
    const tied = tieAware && (tiedPoints.get(p.totalPoints || 0) || 0) > 1 && (p.totalPoints || 0) > 0;
    return {
      discriminator: p.discriminator || '',
      rank,
      rankText: `${tied ? 'T-' : ''}${ordinal(rank)}`.toUpperCase(),
      tied,
      name: p.gamertag || '',
      sponsor: p.prefix || '',
      country: p.customCountry || p.country || '',
      region: regionLabel(p.mainRegion || ''),
      points: p.totalPoints || 0,
      character: chars[0] || '',
      characters: chars,
      status,
      note,
      events: (p.events || []).length,
      movement: '',
    };
  };

  const hasPoints = !!(await db.get(`SELECT 1 FROM circuit_points_config WHERE circuit_id = ? AND points > 0 LIMIT 1`, [circuitId]).catch(() => undefined));
  let rows: StudioLeaderRow[] = [];
  if (hasPoints) {
    const list = standings.filter((p) => (separate ? !p.autoQualified : true) && (p.totalPoints > 0 || p.autoQualified));
    let nonAuto = 0;
    let lastPts: number | null = null;
    let lastRank = 0;
    rows = list.map((p, i) => {
      const rank = p.totalPoints === lastPts ? lastRank : i + 1;
      lastPts = p.totalPoints;
      lastRank = rank;
      let status: StudioLeaderRow['status'] = '';
      let note = '';
      if (p.autoQualified) status = 'auto';
      else {
        nonAuto++;
        if (limit && nonAuto <= limit) status = 'in';
        else if (p.regionalLeader) note = `${regionLabel(p.mainRegion).toUpperCase()} LEADER`;
      }
      return toRow(p, rank, status, note);
    });
  }

  // Qualifier spots by event (when winners don't stay in the standings), open spots as placeholders.
  const slots: StudioSlot[] = [];
  const events = await db
    .all<{ event_id: number; tier_name: string; start_at: number; tname: string; results: number }>(
      `SELECT ct.event_id, ct.tier_name, COALESCE(t.start_at, e.start_at, 0) AS start_at, t.name AS tname,
              (SELECT COUNT(*) FROM player_results pr WHERE pr.event_id = ct.event_id) AS results
       FROM circuit_tournaments ct JOIN events e ON e.event_id = ct.event_id JOIN tournaments t ON t.tournament_id = e.tournament_id
       WHERE ct.circuit_id = ? ORDER BY start_at`,
      [circuitId]
    )
    .catch(() => []);
  const autoRules = await db
    .all<{ tier_group: string; max_placement: number }>(`SELECT tier_group, MAX(max_placement) AS max_placement FROM circuit_auto_qualify WHERE circuit_id = ? GROUP BY tier_group`, [circuitId])
    .catch(() => []);
  const slotsByTier = new Map(autoRules.map((r) => [r.tier_group, r.max_placement]));
  const autoEvents = events.filter((e) => slotsByTier.has(e.tier_name));
  if (autoEvents.length && (separate || !hasPoints)) {
    const byEvent = new Map<number, Array<{ p: any; placement: number }>>();
    for (const p of standings.filter((x) => x.autoQualified)) {
      const ev = (p.events || []).filter((e: any) => e.auto_qualified).sort((a: any, b: any) => (a.start_at || 0) - (b.start_at || 0))[0];
      if (ev) byEvent.set(ev.event_id, [...(byEvent.get(ev.event_id) || []), { p, placement: ev.placement }]);
    }
    const logoOf = (name: string) => {
      const f = tournamentLogo(name);
      return { url: imageDataUrl(f, 500), light: isLightLogo(f) };
    };
    for (const e of autoEvents) {
      const got = (byEvent.get(e.event_id) || []).sort((a, b) => a.placement - b.placement);
      const n = slotsByTier.get(e.tier_name) || 1;
      const lg = logoOf(e.tname);
      for (let i = 0; i < n; i++) {
        const g = got[i];
        slots.push({
          slot: slots.length + 1,
          filled: !!g,
          player: g ? toRow(g.p, 0, 'auto', '', false) : null,
          event: e.tname,
          eventLogo: lg.url,
          eventLogoLight: lg.light,
          tier: e.tier_name,
          placement: g ? ordinal(g.placement) : '',
          placeholder: g ? '' : e.results ? (circuit.graphic_pad_label ? `Passed to the ${circuit.graphic_pad_label}` : 'TBD') : n > 1 ? `Top ${n} at ${e.tname}` : `Winner of ${e.tname}`,
        });
      }
    }
    // Spots no tour event fills (e.g. the Tokon last chance qualifier at the Finals).
    const total = Number(circuit.graphic_aq_slots) || slots.length;
    const padEvent = circuit.graphic_pad_event || '';
    const pad = padEvent ? logoOf(padEvent) : { url: '', light: false };
    while (slots.length < total)
      slots.push({ slot: slots.length + 1, filled: false, player: null, event: padEvent, eventLogo: pad.url, eventLogoLight: pad.light, tier: '', placement: '', placeholder: circuit.graphic_pad_label || 'TBD' });
  }
  const autoQualifiers = separate ? standings.filter((p) => p.autoQualified).map((p, i) => toRow(p, i + 1, 'auto', '', false)) : [];
  const tour = tourFromCircuit(circuit.name);
  const tourFile = circuitLogoFile(circuit);
  const prefs = await readPrefs(`circuit.${circuitId}`);
  const gLogo = gameLogo(game?.abbr);
  // What the latest event changed (the race graphic, the posts).
  const tp = (await tourPulse(circuitId).catch(() => []))[0];
  const pulse = tp ? { last: tp.last, next: tp.next, eventsLeft: tp.eventsLeft, line: tp.line, movers: tp.all || tp.movers, dropped: tp.dropped } : null;
  return {
    circuitId,
    pulse,
    circuit: circuit.name,
    game: gameName,
    gameId: game?.game_id ?? null,
    tour,
    suggestedTheme: await themeFor(tour, false),
    cutoff: limit,
    updated: new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
    hashtag: circuit.hashtag || '',
    rows,
    autoQualifiers,
    slots,
    finals: finalsFor(tour, circuit.name, circuit.graphic_pad_event),
    tourLogo: tourFile ? imageDataUrl(tourFile, 500) : '',
    gameLogo: imageDataUrl(gLogo, 700),
    afgcLogo: imageDataUrl(AFGC_LOGO, 600),
    logoLight: { game: isLightLogo(gLogo), tour: tourFile ? isLightLogo(tourFile) : false },
    texture: imageDataUrl(TEXTURE, 1920),
    prefs,
  };
}

/* ───────────── qualifier preview ───────────── */

/** An upcoming tour event: who's entered (start.gg), ranked by world rating, and how many Finals spots are left. */
export async function studioPreview(circuitId: number, eventId: number | null, link?: string | null, count = 8): Promise<StudioPreview> {
  const board = await studioLeaderboard(circuitId);
  // Its own look, apart from the tour's leaderboard graphic.
  board.prefs = await readPrefs(`preview.${circuitId}`);
  const now = Math.floor(Date.now() / 1000);
  const evs = await db.all<any>(
    `SELECT ct.event_id, ct.tier_name, COALESCE(t.start_at, e.start_at, 0) AS start_at, t.name AS tname, t.city, t.addr_state, t.country_code, COALESCE(t.is_online, 0) AS is_online,
            e.slug AS eslug, COALESCE(t.is_custom, 0) AS is_custom
     FROM circuit_tournaments ct JOIN events e ON e.event_id = ct.event_id JOIN tournaments t ON t.tournament_id = e.tournament_id
     WHERE ct.circuit_id = ? AND NOT EXISTS (SELECT 1 FROM player_results pr WHERE pr.event_id = ct.event_id) AND COALESCE(t.start_at, e.start_at, 0) > ?
     ORDER BY start_at`,
    [circuitId, now - 3 * 86400]
  );
  const events: StudioPreview['events'] = [];
  for (const e of evs) {
    const saved = (await readJson<{ link: string }>(`preview.link.${e.event_id}`))?.link || '';
    const own = e.eslug && /\/event\//.test(String(e.eslug)) ? `https://www.start.gg/${e.eslug}` : '';
    events.push({ eventId: e.event_id, name: e.tname, startAt: e.start_at, tier: e.tier_name || '', link: saved || own, custom: !!e.is_custom });
  }
  const ev = evs.find((e) => e.event_id === eventId) || evs[0] || null;
  const info = ev ? events.find((e) => e.eventId === ev.event_id)! : null;
  if (ev && typeof link === 'string') {
    info!.link = link.trim();
    await writeJson(`preview.link.${ev.event_id}`, { link: link.trim() });
  }
  const rule = ev ? await db.get<{ n: number }>(`SELECT MAX(max_placement) AS n FROM circuit_auto_qualify WHERE circuit_id = ? AND tier_group = ?`, [circuitId, ev.tier_name]).catch(() => undefined) : undefined;
  const qualified = new Set<string>();
  for (const s of board.slots) if (s.player?.discriminator) qualified.add(s.player.discriminator);
  for (const r of [...board.autoQualifiers, ...board.rows.filter((x) => x.status === 'auto')]) if (r.discriminator) qualified.add(r.discriminator);
  const nameOf = new Map<string, string>();
  for (const s of board.slots) if (s.player) nameOf.set(s.player.discriminator, s.player.name);
  for (const r of [...board.autoQualifiers, ...board.rows]) nameOf.set(r.discriminator, r.name);

  let contenders: StudioLeaderRow[] = [];
  const qualifiedHere: string[] = [];
  let entrants = 0;
  let message = '';
  if (!ev) message = 'This tour has no events left.';
  else if (!info!.link) message = "Paste the event's start.gg link (start.gg/tournament/<name>/event/<event>) to read who's entered.";
  else {
    try {
      const seeded = await seedEvent(info!.link);
      entrants = seeded.rows.length;
      const teams = new Map<string, string[]>();
      if (board.gameId) {
        for (const r of await db.all<{ discriminator: string; name: string }>(`SELECT pc.discriminator, c.name FROM player_characters pc JOIN characters c ON c.id = pc.character_id WHERE pc.game_id = ?`, [board.gameId]))
          if (!teams.has(r.discriminator)) teams.set(r.discriminator, [r.name]);
        for (const t of await db.all<{ discriminator: string; characters: string }>(`SELECT discriminator, characters FROM player_teams WHERE game_id = ?`, [board.gameId]).catch(() => [])) {
          try {
            const list = JSON.parse(t.characters);
            if (Array.isArray(list) && list.length) teams.set(t.discriminator, list.map(String).slice(0, 4));
          } catch {
            /* keep the main */
          }
        }
      }
      for (const r of seeded.rows) {
        if (qualified.has(r.discriminator)) {
          qualifiedHere.push(nameOf.get(r.discriminator) || r.gamertag);
          continue;
        }
        if (contenders.length >= Math.max(4, Math.min(16, count))) continue;
        const chars = teams.get(r.discriminator) || [];
        const own = await db.get<{ country: string | null }>(`SELECT COALESCE(custom_country, country) AS country FROM players WHERE discriminator = ?`, [r.discriminator]).catch(() => undefined);
        contenders.push({
          discriminator: r.discriminator,
          rank: contenders.length + 1,
          rankText: ordinal(contenders.length + 1).toUpperCase(),
          tied: false,
          name: r.gamertag,
          sponsor: r.prefix || '',
          country: own?.country || r.country || '',
          region: '',
          points: r.worldRank || 0,
          character: chars[0] || '',
          characters: chars,
          status: '',
          note: '',
          events: 0,
          movement: '',
        });
      }
      if (!entrants) message = 'Nobody has entered on start.gg yet.';
    } catch (err) {
      message = `Couldn't read the entrants: ${(err as Error)?.message || err}`;
    }
  }
  const place = ev ? (ev.is_online ? 'ONLINE' : [ev.city, ev.addr_state || ev.country_code].filter(Boolean).join(', ').toUpperCase()) : '';
  return {
    board,
    events,
    eventId: ev?.event_id ?? null,
    eventName: ev?.tname || '',
    startAt: ev?.start_at || 0,
    place,
    link: info?.link || '',
    entrants,
    contenders,
    qualifiedHere,
    spotsHere: Number(rule?.n) || 0,
    spotsLeft: board.slots.filter((s) => !s.filled).length,
    spotsTotal: board.slots.length,
    message,
  };
}

/* ───────────── saving ───────────── */

const safeName = (s: string) =>
  (s || 'Graphic')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'Graphic';

/**
 * Saves the pages. Top 8 graphics go in the event's own folder (Exports\Events\2026\2026-11-07
 * Headstomper 2026\GGST - Top 8 Matchups.png); leaderboards in Exports\Leaderboards\<circuit>\<date>.
 */
export async function exportStudio(kind: StudioKind, title: string, pages: StudioExportPage[], place?: { event?: string; startAt?: number | null; timezone?: string | null; game?: string; fileName?: string; rankings?: string }): Promise<{ folder: string; files: string[] }> {
  let folder: string;
  let nameOf = (p: StudioExportPage) => safeName(p.name);
  if (place?.rankings) {
    // World rankings: Exports\Rankings\<game>\<date>.
    folder = rankingsFolder(place.rankings);
  } else if (place?.event && place.fileName) {
    // A graphic about one event that isn't a Top 8 (Road to…): in that event's folder, under its own name.
    folder = eventFolder(place.event, place.startAt, place.timezone);
    nameOf = () => safeName(place.fileName!);
  } else if (kind === 'leaderboard') {
    folder = leaderboardFolder(title);
    nameOf = (p) => safeName(p.name.replace(/^.* - /, '')) || 'Leaderboard';
  } else if (place?.event) {
    folder = eventFolder(place.event, place.startAt, place.timezone);
    nameOf = () => safeName(`${place.game ? `${place.game} - ` : ''}${KIND_FOLDER[kind]}`);
  } else folder = path.join(STUDIO_EXPORTS, KIND_FOLDER[kind] || 'Other', safeName(title));
  fs.mkdirSync(folder, { recursive: true });
  const files: string[] = [];
  for (const p of pages || []) {
    const base = path.join(folder, nameOf(p));
    if (p.png) {
      fs.writeFileSync(`${base}.png`, Buffer.from(p.png.replace(/^data:image\/png;base64,/, ''), 'base64'));
      files.push(`${base}.png`);
    }
    if (p.svg) {
      fs.writeFileSync(`${base}.svg`, p.svg, 'utf8');
      files.push(`${base}.svg`);
    }
  }
  return { folder, files };
}

/** Which Top 8 graphics of an event are already saved: "<game>|<kind>" → when (ms), for the Whole event screen. */
export function studioExported(place: { event: string; startAt?: number | null; timezone?: string | null }, games: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  if (!place?.event) return out;
  const folder = eventFolder(place.event, place.startAt, place.timezone);
  for (const game of games || [])
    for (const kind of ['matchups', 'results', 'champion'] as const) {
      const file = path.join(folder, `${safeName(`${game ? `${game} - ` : ''}${KIND_FOLDER[kind]}`)}.png`);
      try {
        out[`${game}|${kind}`] = fs.statSync(file).mtimeMs;
      } catch {
        /* not saved yet */
      }
    }
  return out;
}

export function studioFolder(kind?: StudioKind): string {
  return kind === 'leaderboard' ? LEADERBOARD_EXPORTS : EVENTS_EXPORTS;
}

/* ───────────── crop preview (Graphics > Crops) ───────────── */

/** The shapes each Affinity crop template has, one artboard each. */
export const CROP_SHAPES = ['436x218', '560x100', '288x96', '240x60', '472x472', '236x472', '145x218', '150x200', '300x200', '133x100'];

const normName = (x: string) => x.toLowerCase().replace(/\.[^.]+$/, '').replace(/^(?:full|file)_|_0$|_standing$|_fighting$|_figthing$/gi, '').replace(/[^a-z0-9]/g, '');

/** Games that have template crops in character images v2, with how many characters each. */
export function cropGames(): Array<{ folder: string; count: number }> {
  try {
    return fs
      .readdirSync(CROPS_V2_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => ({ folder: d.name, count: listCropFiles(path.join(CROPS_V2_DIR, d.name, `framed ${CROP_SHAPES[0]}`)).length }))
      .filter((g) => g.count > 0)
      .sort((a, b) => a.folder.localeCompare(b.folder));
  } catch {
    return [];
  }
}

/** Pictures in a folder and its subfolders, as paths relative to it ("Standing/Hulk_Standing.png"). */
function listCropFiles(dir: string, sub = ''): string[] {
  let out: string[] = [];
  try {
    for (const d of fs.readdirSync(path.join(dir, sub), { withFileTypes: true })) {
      const rel = sub ? `${sub}/${d.name}` : d.name;
      if (d.isDirectory()) out = out.concat(listCropFiles(dir, rel));
      else if (/\.png$/i.test(d.name)) out.push(rel);
    }
  } catch {
    /* no folder */
  }
  return out.sort((a, b) => a.localeCompare(b));
}

/** The Affinity template a crop came from. */
function cropTemplate(folder: string, rel: string): string {
  const parts = rel.split('/');
  const base = parts.pop()!.replace(/\.png$/i, '');
  if (folder === 'mbaacc') return path.join(CROP_TEMPLATES_DIR, 'mbaacc', 'characters', `${base}.af`);
  return path.join(CROP_TEMPLATES_DIR, folder, parts.length ? `${parts.join(' ')} ${base}.af` : `${base}.af`);
}

export interface CropPreviewRow {
  name: string;
  rel: string;
  template: string;
  hasTemplate: boolean;
  /** Template crop per shape ('' when missing). */
  crops: Record<string, string>;
  /** Your own crop folders (in character images) that have this character: these win over the template crop. */
  own: string[];
}

/** Every character of a game with its template crop for each shape, small enough to show in a grid. */
export function cropPreview(folder: string): CropPreviewRow[] {
  if (!folder || /[\\/]|\.\./.test(folder)) return [];
  const v2 = path.join(CROPS_V2_DIR, folder);
  const ownFolders = sizeFolders(path.join(CHAR_DIR, folder), false).map((f) => {
    const names = new Set(listCropFiles(f.dir).map((r) => normName(r.split('/').pop() || '')));
    return { name: f.name, names };
  });
  return listCropFiles(path.join(v2, `framed ${CROP_SHAPES[0]}`)).map((rel) => {
    const file = rel.split('/').pop() || rel;
    const n = normName(file);
    const crops: Record<string, string> = {};
    for (const shape of CROP_SHAPES) {
      const [w] = shape.split('x').map(Number);
      crops[shape] = imageDataUrl(path.join(v2, `framed ${shape}`, ...rel.split('/')), Math.min(240, w * 2), false);
    }
    const template = cropTemplate(folder, rel);
    return {
      name: artName(file.replace(/\.png$/i, ''), path.join(v2, `framed ${CROP_SHAPES[0]}`, ...rel.split('/'))),
      rel,
      template,
      hasTemplate: fs.existsSync(template),
      crops,
      own: ownFolders.filter((o) => o.names.has(n)).map((o) => o.name),
    };
  });
}

/** Copies crops you re-exported from the templates (newer than the copy in Assets) into character images v2. */
export function cropSync(): { copied: number; folder: string } {
  const src = path.join(CROP_TEMPLATES_DIR, 'Export');
  let copied = 0;
  const walk = (rel: string[]) => {
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(path.join(src, ...rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of entries) {
      if (d.isDirectory()) {
        walk([...rel, d.name]);
        continue;
      }
      if (!/\.png$/i.test(d.name)) continue;
      let to = [...rel, d.name];
      // Export\mbaacc\characters\framed WxH\x.png  ->  mbaacc\framed WxH\characters\x.png (the app's layout)
      if (to[0] === 'mbaacc' && to[1] === 'characters') to = ['mbaacc', to[2], 'characters', ...to.slice(3)];
      const from = path.join(src, ...rel, d.name);
      const dest = path.join(CROPS_V2_DIR, ...to);
      try {
        const a = fs.statSync(from);
        const b = fs.existsSync(dest) ? fs.statSync(dest) : null;
        if (b && b.mtimeMs >= a.mtimeMs && b.size === a.size) continue;
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(from, dest);
        copied++;
      } catch (err) {
        log(`Crop copy failed for ${from}: ${(err as Error)?.message || err}`);
      }
    }
  };
  walk([]);
  return { copied, folder: CROPS_V2_DIR };
}

/** A game name the art lookup recognises, per character images folder. */
const CROP_GAME_NAMES: Record<string, string> = {
  gbvsr: 'Granblue Fantasy Versus: Rising',
  ggst: 'Guilty Gear -Strive-',
  bbcf: 'BlazBlue: Central Fiction',
  uni2: 'Under Night In-Birth II Sys:Celes',
  mbtl: 'Melty Blood: Type Lumina',
  mbaacc: 'Melty Blood: Actress Again Current Code',
  dbfz: 'Dragon Ball FighterZ',
  rev2: 'Guilty Gear Xrd Rev 2',
  'ggac+r': 'Guilty Gear XX Accent Core +R',
  sg2nd: 'Skullgirls 2nd Encore',
  dfci: 'Dengeki Bunko: Fighting Climax',
  Tokon: 'Marvel Tokon: Fighting Souls',
  Avatar: 'Avatar Legends: The Fighting Game',
};

/**
 * The characters of a game the graphics can draw (their full art is found), in order, with the
 * name to ask for and the Affinity template their crops come from. Used to fill sample graphics.
 */
export function cropCharacters(folder: string): { gameName: string; characters: Array<{ name: string; template: string; hasTemplate: boolean }> } {
  const gameName = CROP_GAME_NAMES[folder] || '';
  if (!gameName) return { gameName: '', characters: [] };
  return { gameName, characters: artList(folder).map((c) => ({ name: c.name, template: c.template, hasTemplate: fs.existsSync(c.template) })) };
}

const artListMem = new Map<string, { at: number; list: Array<{ name: string; full: string; template: string }> }>();

/**
 * The characters of a game the graphics can draw, read from its art (character images\<game>:
 * full_<Name>_0.png, Tokon's Standing\, mbaacc's characters\), each with the Affinity template
 * its backup crops come from. Kept for a few seconds so switching views is quick.
 */
function artList(folder: string): Array<{ name: string; full: string; template: string }> {
  const gameName = CROP_GAME_NAMES[folder] || '';
  if (!gameName) return [];
  const hit = artListMem.get(folder);
  if (hit && Date.now() - hit.at < 15000) return hit.list;
  const dir = path.join(CHAR_DIR, folder);
  const files = (sub: string) => {
    try {
      return fs.readdirSync(path.join(dir, sub)).filter((f) => /\.png$/i.test(f)).map((f) => (sub ? `${sub}/${f}` : f));
    } catch {
      return [] as string[];
    }
  };
  let rels = files('').filter((f) => /^(?:full|file)_.+_\d\.png$/i.test(f));
  if (!rels.length) rels = files('Standing').filter((f) => /_standing\.png$/i.test(f));
  if (!rels.length) rels = files('characters').filter((f) => /^full_.+_\d\.png$/i.test(f));
  const seen = new Set<string>();
  const list: Array<{ name: string; full: string; template: string }> = [];
  for (const rel of rels.sort((a, b) => a.localeCompare(b))) {
    const name = artName((rel.split('/').pop() || '').replace(/\.png$/i, ''), path.join(dir, ...rel.split('/')));
    const full = characterImageFile(gameName, name);
    if (!full || seen.has(full)) continue;
    seen.add(full);
    list.push({ name, full, template: cropTemplate(folder, path.relative(dir, full).split(path.sep).join('/')) });
  }
  artListMem.set(folder, { at: Date.now(), list });
  return list;
}

/** Games the graphics can draw, with how many characters each and how many faces you've placed by hand. */
export function faceGames(): Array<{ folder: string; count: number; done: number }> {
  const map = faces();
  return Object.keys(CROP_GAME_NAMES)
    .map((folder) => {
      const list = artList(folder);
      const done = list.filter((c) => map[path.relative(CHAR_DIR, c.full).split(path.sep).join('/')]?.manual).length;
      return { folder, count: list.length, done };
    })
    .filter((g) => g.count > 0)
    .sort((a, b) => a.folder.localeCompare(b.folder));
}

/* ───────────── face mode (Graphics > Crops > Face mode) ───────────── */

export interface FaceEntry {
  name: string;
  /** Key in faces.json ("gbvsr/full_Anila_0.png"). */
  rel: string;
  thumb: string;
  aspect: number;
  /** [x, y, width, height] of the face, as fractions of the picture's width and height. */
  face: [number, number, number, number] | null;
  nudge: { dx?: number; dy?: number; zoom?: number } | null;
  /** You placed it by hand (not the automatic guess). */
  manual: boolean;
  template: string;
  hasTemplate: boolean;
}

/** A game's characters with the face the graphics frame on. */
export function faceCharacters(folder: string): { gameName: string; characters: FaceEntry[] } {
  const gameName = CROP_GAME_NAMES[folder] || '';
  const characters = artList(folder).map((c) => ({ ...c, hasTemplate: fs.existsSync(c.template) }));
  const map = faces();
  return {
    gameName,
    characters: characters.map((c) => {
      const full = c.full;
      const rel = path.relative(CHAR_DIR, full).split(path.sep).join('/');
      const f = map[rel] || {};
      const px = pixelSize(full);
      return {
        name: artDisplayName(gameName, c.name),
        rel,
        thumb: imageDataUrl(full, 160, false),
        aspect: f.aspect || (px.w && px.h ? px.w / px.h : 1),
        face: Array.isArray(f.face) && f.face.length === 4 ? f.face : null,
        nudge: f.nudge || null,
        manual: !!f.manual,
        template: c.template,
        hasTemplate: c.hasTemplate,
      };
    }),
  };
}

/**
 * Every picture of one character (its default one first, then "background", "costume 2"…),
 * with its face box, for the Top 8 live editor. `pick` is what the graphic saves to use it.
 */
export function characterPictures(
  gameName: string,
  name: string
): { base: string; pictures: Array<{ pick: string; label: string; rel: string; thumb: string; aspect: number; face: [number, number, number, number] | null; nudge: { dx?: number; dy?: number; zoom?: number } | null; manual: boolean }> } {
  const base = characterBaseName(name);
  const def = characterImageFile(gameName, base);
  if (!def || !path.resolve(def).startsWith(CHAR_DIR + path.sep)) return { base, pictures: [] };
  const numbered = /_\d\.png$/i.test(def);
  const idx = numbered ? artIndexes(def) : [];
  const defV = numbered ? Number(/_(\d)\.png$/i.exec(def)![1]) : 0;
  const files = numbered && idx.length > 1 ? [def, ...idx.filter((v) => v !== defV).map((v) => def.replace(/_\d\.png$/i, `_${v}.png`))] : artAlternates(def);
  const map = faces();
  return {
    base,
    pictures: files.map((f) => {
      const rel = path.relative(CHAR_DIR, f).split(path.sep).join('/');
      // numbered art: "(n)" is file _n-1; Tokon: "(n)" is the n-th picture (standing, then action)
      const v = numbered ? Number(/_(\d)\.png$/i.exec(f)![1]) : files.indexOf(f);
      const e = map[rel] || {};
      const px = pixelSize(f);
      return {
        pick: f === def ? base : `${base} (${v + 1})`,
        label: f === def ? (files.length > 1 ? 'main' : '') : artVariantLabel(f),
        rel,
        thumb: imageDataUrl(f, 160, false),
        aspect: e.aspect || (px.w && px.h ? px.w / px.h : 1),
        face: Array.isArray(e.face) && e.face.length === 4 ? e.face : null,
        nudge: e.nudge || null,
        manual: !!e.manual,
      };
    }),
  };
}

function faceFile(rel: string): string {
  const file = path.resolve(CHAR_DIR, ...String(rel || '').split('/'));
  if (!rel || !file.startsWith(CHAR_DIR + path.sep) || !fs.existsSync(file)) throw new Error(`No picture at character images\\${rel}`);
  return file;
}

/**
 * Renames a character's art so it matches the character name start.gg uses
 * ("file_AangA_0.png" → "file_Avatar_Aang_0.png"): every numbered file of that character,
 * the same files in the crop folders under it, hand-made crops named after the character,
 * and its saved faces. Art with no _0 file gets renumbered from _0.
 */
export function renameArt(rel: string, newName: string): { success: boolean; rel: string; renamed: number } {
  const file = faceFile(rel);
  const dir = path.dirname(file);
  const base = path.basename(file);
  const nice = String(newName || '').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim();
  if (!nice) throw new Error('Type the character’s name.');
  const stem = nice.replace(/ /g, '_');
  const moves: Array<[string, string]> = [];
  let oldName = '';
  let newRel = '';
  const m = /^(full|file)_(.+)_(\d+)\.png$/i.exec(base);
  const sm = /^(.+?)_standing\.png$/i.exec(base);
  if (m) {
    const [, prefix, oldStem] = m;
    oldName = oldStem.replace(/_/g, ' ');
    const re = new RegExp(`^(full|file)_${oldStem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}_(\\d+)\\.png$`, 'i');
    const mine = fs.readdirSync(dir).filter((f) => re.test(f));
    const idx = mine.map((f) => Number(re.exec(f)![2])).sort((a, b) => a - b);
    const shift = idx.includes(0) ? 0 : idx[0] || 0;
    for (const f of mine) {
      const mm = re.exec(f)!;
      const to = `${mm[1]}_${stem}_${Number(mm[2]) - shift}.png`;
      moves.push([f, to]);
      if (f === base) newRel = to;
    }
    void prefix;
  } else if (sm) {
    oldName = sm[1].replace(/_/g, ' ');
    newRel = `${stem}_Standing.png`;
    moves.push([base, newRel]);
  } else throw new Error('This picture isn’t named like character art (full_Name_0.png).');
  if (oldName.toLowerCase() === nice.toLowerCase() && moves.every(([a, b]) => a === b)) return { success: true, rel, renamed: 0 };
  // Never overwrite another character's art.
  for (const [from, to] of moves) {
    if (from.toLowerCase() !== to.toLowerCase() && fs.existsSync(path.join(dir, to))) throw new Error(`There's already art called ${to}. Pick another name (or move that file first).`);
  }
  // The same files in the crop folders under the art folder, and hand-made crops named after the character.
  const subs = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  const all: Array<[string, string]> = moves.map(([a, b]) => [path.join(dir, a), path.join(dir, b)]);
  for (const sub of subs) {
    const sd = path.join(dir, sub);
    for (const [a, b] of moves) if (fs.existsSync(path.join(sd, a)) && !fs.existsSync(path.join(sd, b))) all.push([path.join(sd, a), path.join(sd, b)]);
    for (const f of fs.readdirSync(sd)) {
      if (f.replace(/\.[a-z]+$/i, '').toLowerCase() === oldName.toLowerCase()) {
        const to = path.join(sd, nice + path.extname(f));
        if (!fs.existsSync(to)) all.push([path.join(sd, f), to]);
      }
    }
  }
  for (const [a, b] of all) {
    if (a === b) continue;
    // A change of letter case only needs a stop in between on Windows.
    if (a.toLowerCase() === b.toLowerCase()) {
      fs.renameSync(a, `${a}.renaming`);
      fs.renameSync(`${a}.renaming`, b);
    } else fs.renameSync(a, b);
  }
  // Saved faces follow the files.
  const relOf = (abs: string) => path.relative(CHAR_DIR, abs).split(path.sep).join('/');
  const map = faces();
  let changed = false;
  for (const [a, b] of all) {
    const ka = relOf(a);
    if (map[ka]) {
      map[relOf(b)] = map[ka];
      delete map[ka];
      changed = true;
    }
  }
  if (changed) {
    try {
      fs.copyFileSync(FACES, FACES.replace(/\.json$/i, '.backup.json'));
    } catch {
      /* first save */
    }
    fs.writeFileSync(FACES, JSON.stringify(map, null, 1));
    facesCache = null;
  }
  forgetArtFolders();
  artListMem.clear();
  log(`Art renamed: ${oldName} → ${nice} (${all.length} files) in ${relOf(dir)}`);
  return { success: true, rel: relOf(path.join(dir, newRel)), renamed: all.length };
}

/** The full art, big enough to place the face on. */
export function faceArt(rel: string): { url: string; aspect: number } {
  const file = faceFile(rel);
  const px = pixelSize(file);
  return { url: imageDataUrl(file, 1400, false), aspect: px.w && px.h ? px.w / px.h : 1 };
}

let facesBackedUp = false;

/**
 * Adjust a character's framing from a graphic's preview: move (in box widths / heights) and zoom
 * on top of what's saved, for every graphic from now on. A picture with no face yet gets the
 * automatic one first. Returns what was there before, for Undo.
 */
export function adjustFace(rel: string, change: { dx?: number; dy?: number; zoom?: number }): { face: [number, number, number, number]; nudge: { dx?: number; dy?: number; zoom?: number } | null } {
  const file = faceFile(rel);
  const prev = faces()[rel] || {};
  let face: [number, number, number, number] = Array.isArray(prev.face) && prev.face.length === 4 ? prev.face : (null as any);
  if (!face) {
    const px = pixelSize(file);
    const aspect = px.w && px.h ? px.w / px.h : 1;
    const fh = 0.12;
    const fw = (fh / aspect) * 0.85;
    face = [0.5 - fw / 2, 0.15, fw, fh];
  }
  const n = prev.nudge || {};
  const zoom = Math.max(0.3, Math.min(4, (n.zoom || 1) * (Number(change.zoom) || 1)));
  const nudge = { dx: (n.dx || 0) + (Number(change.dx) || 0), dy: (n.dy || 0) + (Number(change.dy) || 0), zoom };
  saveFace(rel, face, nudge);
  return { face, nudge: prev.nudge || null };
}

/**
 * Saves the face you placed (and an overall nudge) for a character in faces.json. Moving
 * or resizing the box drops that character's old per-size tweaks ("frames"): they were
 * set against the old box and would push the new framing off (Axl, Nov 2026).
 */
export function saveFace(rel: string, face: [number, number, number, number], nudge?: { dx?: number; dy?: number; zoom?: number } | null): { success: boolean } {
  const file = faceFile(rel);
  if (!Array.isArray(face) || face.length !== 4 || face.some((v) => typeof v !== 'number' || !isFinite(v))) throw new Error('That face box is not valid.');
  const clamp = (v: number) => Math.round(Math.max(-0.5, Math.min(1.5, v)) * 10000) / 10000;
  let data: Record<string, any> = {};
  try {
    data = JSON.parse(fs.readFileSync(FACES, 'utf8'));
  } catch {
    data = {};
  }
  if (!facesBackedUp && fs.existsSync(FACES)) {
    fs.copyFileSync(FACES, FACES.replace(/\.json$/i, '.backup.json'));
    facesBackedUp = true;
  }
  const px = pixelSize(file);
  const prev = data[rel] || {};
  const next: Record<string, any> = { ...prev, face: face.map(clamp), aspect: prev.aspect || (px.w && px.h ? Math.round((px.w / px.h) * 10000) / 10000 : 1), manual: true, savedAt: Date.now() };
  const n = nudge || {};
  const clean: Record<string, number> = {};
  if (n.dx) clean.dx = Math.round(n.dx * 1000) / 1000;
  if (n.dy) clean.dy = Math.round(n.dy * 1000) / 1000;
  if (n.zoom && Math.abs(n.zoom - 1) > 0.001) clean.zoom = Math.round(n.zoom * 1000) / 1000;
  if (Object.keys(clean).length) next.nudge = clean;
  else delete next.nudge;
  delete next.auto;
  const moved = !Array.isArray(prev.face) || prev.face.some((v: number, i: number) => Math.abs(v - next.face[i]) > 0.0005);
  if (moved) delete next.frames;
  data[rel] = next;
  const tmp = `${FACES}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
  fs.renameSync(tmp, FACES);
  facesCache = null;
  return { success: true };
}
