// src/main/ipc/studio.ts
//
// Graphics studio: "studio:<method>" channels.
import { BrowserWindow, clipboard, dialog, ipcMain, net, shell } from 'electron';
import { importTournamentLogo } from '../services/graphics.service';
import fs from 'fs';
import { log } from '../logger';
import {
  exportStudio,
  missingFonts,
  saveStudioPrefs,
  saveTeam,
  saveTop8,
  saveTourTheme,
  studioAssets,
  studioCircuits,
  studioRankings,
  studioExported,
  studioPreview,
  studioContext,
  studioFolder,
  studioFonts,
  studioLeaderboard,
  studioPlayer,
  studioRoster,
  studioThemeArt,
  studioTop8,
  cropCharacters,
  deleteStudioLook,
  saveStudioLook,
  setDefaultStudioLook,
  studioLooks,
  faceArt,
  faceCharacters,
  characterPictures,
  adjustFace,
  addCharacter,
  faceGames,
  saveFace,
  renameArt,
  cropGames,
  cropPreview,
  cropSync,
  CROP_TEMPLATES_DIR,
  CROPS_V2_DIR,
} from '../services/studio.service';

/**
 * Downloads a logo from a link: the picture itself, or a page that shows one (a tournament's
 * own site): its preview picture is used.
 *
 * Never from Liquipedia: their terms allow the API only (reading their pages or files is
 * scraping), and the images there carry their own licences. Save such a logo yourself from its
 * owner and use "Choose logo…" or Paste.
 */
const isLiquipedia = (u: string) => {
  try {
    return /(^|\.)liquipedia\.net$/i.test(new URL(u).hostname);
  } catch {
    return false;
  }
};
const NO_LIQUIPEDIA = "The app doesn't download from Liquipedia (their rules allow the API only, and logos there have their own licences). Get the logo from the organizer's site or start.gg page, then use Choose logo… or Paste.";

export async function downloadLogo(link: string): Promise<{ data: Buffer; ext: string }> {
  const url = link.trim();
  if (!/^https?:\/\//i.test(url)) throw new Error('Paste a link that starts with http:// or https://');
  if (isLiquipedia(url)) throw new Error(NO_LIQUIPEDIA);
  const get = async (u: string) => {
    if (isLiquipedia(u)) throw new Error(NO_LIQUIPEDIA);
    const res = await net.fetch(u, { headers: { 'User-Agent': 'AFGC-Hub/1.0 (tournament logo download)', Accept: 'image/png,image/webp,image/svg+xml,image/*,text/html;q=0.8' } });
    if (isLiquipedia(res.url || '')) throw new Error(NO_LIQUIPEDIA);
    if (!res.ok) throw new Error(`The link answered ${res.status} ${res.statusText || ''}`.trim());
    return res;
  };
  let res = await get(url);
  let type = (res.headers.get('content-type') || '').toLowerCase();
  if (type.includes('text/html')) {
    const html = await res.text();
    const m =
      /<a[^>]+class="[^"]*internal[^"]*"[^>]+href="([^"]+)"/i.exec(html) || // a MediaWiki "File:" page: the original file
      /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i.exec(html) ||
      /<meta[^>]+content="([^"]+)"[^>]+property="og:image"/i.exec(html);
    if (!m) throw new Error("That page doesn't show a picture the app can find. Right-click the logo, choose Copy image address, and paste that link.");
    res = await get(new URL(m[1].replace(/&amp;/g, '&'), url).toString());
    type = (res.headers.get('content-type') || '').toLowerCase();
  }
  const ext = type.includes('png') ? '.png' : type.includes('jpeg') || type.includes('jpg') ? '.jpg' : type.includes('webp') ? '.webp' : type.includes('svg') ? '.svg' : '';
  if (!ext) throw new Error(`That link isn't a PNG, JPG, WEBP or SVG picture (${type || 'unknown type'}).`);
  const data = Buffer.from(await res.arrayBuffer());
  if (data.length < 64) throw new Error('The picture came back empty.');
  return { data, ext };
}

function handle(channel: string, fn: (...args: any[]) => Promise<unknown> | unknown) {
  ipcMain.handle(channel, async (_event, ...args) => {
    try {
      return await fn(...args);
    } catch (err) {
      log(`IPC ${channel} failed: ${(err as Error)?.stack || err}`);
      throw new Error((err as Error)?.message || String(err));
    }
  });
}

export function registerStudioHandlers() {
  handle('studio:context', (eventId: number | null, tournament: string, gameName: string) => studioContext(eventId ?? null, tournament || '', gameName || ''));
  handle('studio:assets', (reqs) => studioAssets(reqs || []));
  handle('studio:fonts', (theme) => ({ css: studioFonts(theme), missing: missingFonts(theme) }));
  handle('studio:themeArt', (theme) => studioThemeArt(theme));
  handle('studio:savePrefs', (key: string, prefs) => saveStudioPrefs(key, prefs));
  handle('studio:saveTourTheme', (tour: string, theme: string) => saveTourTheme(tour, theme));
  handle('studio:circuits', () => studioCircuits());
  handle('studio:leaderboard', (circuitId: number) => studioLeaderboard(Number(circuitId)));
  handle('studio:rankings', (gameId: number, count?: number, region?: string) => studioRankings(Number(gameId), Number(count) || 10, String(region || '')));
  handle('studio:top8', (eventId: number, mode: 'matchups' | 'results', phaseName?: string, phaseGroup?: string, refresh?: boolean) =>
    studioTop8(Number(eventId), mode === 'results' ? 'results' : 'matchups', phaseName || '', phaseGroup || '', !!refresh)
  );
  handle('studio:saveTop8', (eventId: number, mode: 'matchups' | 'results', players) => saveTop8(Number(eventId), mode === 'results' ? 'results' : 'matchups', players || []));
  handle('studio:player', (discriminator: string, gameId: number | null) => studioPlayer(String(discriminator || ''), gameId ?? null));
  handle('studio:roster', (gameId: number | null, gameName: string) => studioRoster(gameId ?? null, gameName || ''));
  handle('studio:addCharacter', (gameName: string, name: string, withPicture: boolean) => addCharacter(String(gameName || ''), String(name || ''), !!withPicture));
  handle('studio:saveTeam', (discriminator: string, gameId: number, characters: string[]) => saveTeam(String(discriminator || ''), Number(gameId), characters || []));
  handle('studio:preview', (circuitId: number, eventId?: number | null, link?: string | null, count?: number) => studioPreview(Number(circuitId), eventId == null ? null : Number(eventId), link, Number(count) || 8));
  handle('studio:exported', (place, games: string[]) => studioExported(place || { event: '' }, games || []));
  handle('studio:export', (kind, title: string, pages, place) => exportStudio(kind, title, pages || [], place));
  // Graphics > Crops: the template crops per character, and the Affinity templates they come from.
  handle('studio:cropGames', () => cropGames());
  handle('studio:cropPreview', (folder: string) => cropPreview(String(folder || '')));
  handle('studio:cropSync', () => cropSync());
  // Saved looks per graphic (Top 8 matchups, results, leaderboards).
  handle('studio:looks', (kind: string) => studioLooks(String(kind || '')));
  handle('studio:saveLook', (kind: string, look) => saveStudioLook(String(kind || ''), look));
  handle('studio:defaultLook', (kind: string, name: string | null) => setDefaultStudioLook(String(kind || ''), name ? String(name) : null));
  handle('studio:deleteLook', (kind: string, name: string) => deleteStudioLook(String(kind || ''), String(name || '')));
  handle('studio:faceGames', () => faceGames());
  handle('studio:faceCharacters', (folder: string) => faceCharacters(String(folder || '')));
  handle('studio:faceArt', (rel: string) => faceArt(String(rel || '')));
  handle('studio:adjustFace', (rel: string, change: { dx?: number; dy?: number; zoom?: number }) => adjustFace(String(rel || ''), change || {}));
  handle('studio:characterPictures', (gameName: string, name: string) => characterPictures(String(gameName || ''), String(name || '')));
  handle('studio:renameArt', (rel: string, name: string) => renameArt(String(rel || ''), String(name || '')));
  handle('studio:saveFace', (rel: string, face: [number, number, number, number], nudge?: { dx?: number; dy?: number; zoom?: number } | null) => saveFace(String(rel || ''), face, nudge));
  handle('studio:cropCharacters', (folder: string) => cropCharacters(String(folder || '')));
  handle('studio:cropOpen', async (file: string) => {
    const f = String(file || '');
    if (!f.toLowerCase().endsWith('.af') || !f.startsWith(CROP_TEMPLATES_DIR) || !fs.existsSync(f)) throw new Error("That character's Affinity template isn't in Desktop\\AFGC Crop Templates.");
    const err = await shell.openPath(f);
    if (err) throw new Error(err);
  });
  handle('studio:cropFolders', async (which: string) => {
    const dir = which === 'templates' ? CROP_TEMPLATES_DIR : CROPS_V2_DIR;
    fs.mkdirSync(dir, { recursive: true });
    await shell.openPath(dir);
  });
  handle('studio:openFolder', async (target?: string, kind?: string) => {
    const dir = target && fs.existsSync(target) ? target : studioFolder(kind as any);
    fs.mkdirSync(dir, { recursive: true });
    await shell.openPath(dir);
  });
  // A tournament logo from a file you pick, or a picture you copied (browser: right-click > Copy image).
  handle('studio:importLogo', async (tournament: string, from: 'file' | 'clipboard' | 'url', url?: string) => {
    if (!tournament) throw new Error('Pick a tournament first.');
    if (from === 'url') return importTournamentLogo(tournament, await downloadLogo(url || ''));
    if (from === 'clipboard') {
      const img = clipboard.readImage();
      if (img.isEmpty()) throw new Error('There is no picture on the clipboard. Right-click the logo in your browser and choose Copy image, then try again.');
      return importTournamentLogo(tournament, { png: img.toPNG() });
    }
    const win = BrowserWindow.getFocusedWindow();
    const opts = { title: `Logo for ${tournament}`, properties: ['openFile' as const], filters: [{ name: 'Logos', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg'] }] };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || !res.filePaths.length) return null;
    return importTournamentLogo(tournament, { file: res.filePaths[0] });
  });

  handle('studio:pickImage', async () => {
    const win = BrowserWindow.getFocusedWindow();
    const opts = { properties: ['openFile' as const], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    return res.canceled || !res.filePaths.length ? null : res.filePaths[0];
  });
}
