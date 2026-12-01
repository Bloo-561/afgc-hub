// src/main/ipc/circuit.ts
import { BrowserWindow, clipboard, dialog, ipcMain } from 'electron';
import fs from 'fs';
import path from 'path';
import { CircuitService, TOUR_LOGO_FOLDER, characterNamesWithArt, circuitLogoFile } from '../services/circuit.service';
import { imageDataUrl } from '../services/upcoming.service';
import { downloadLogo } from './studio';
import { clearQualificationCache, getEntryRule, qualificationService, setEntryRule } from '../services/qualification.service';
import { roadService } from '../services/road.service';
import { tourPulse } from '../services/tour-pulse';
import { deadlines, setDeadline } from '../services/deadlines.service';
import { challongeStandings, matchRows, parseStandings, rememberLinks } from '../services/external-import';
import { getSecret, setSecret } from '../settings';
import { writeCircuitGraphics } from '../services/graphics.service';

const service = new CircuitService();

/** Saves a circuit's logo in Assets\pro tour logos as "<circuit name>.<ext>"; an older one moves to _replaced. */
async function saveCircuitLogo(circuitId: number, from: { file?: string; data?: Buffer; ext?: string }) {
  const circuit: any = await service.getById(circuitId);
  if (!circuit) throw new Error('Circuit not found');
  const ext = (from.file ? path.extname(from.file).toLowerCase() : from.ext || '.png').replace('.jpeg', '.jpg') || '.png';
  if (!['.png', '.jpg', '.webp', '.svg'].includes(ext)) throw new Error('Use a PNG, JPG, WEBP or SVG logo.');
  fs.mkdirSync(TOUR_LOGO_FOLDER, { recursive: true });
  const base = String(circuit.name).replace(/[<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').trim() || `Circuit ${circuitId}`;
  const target = path.join(TOUR_LOGO_FOLDER, `${base}${ext}`);
  // Read the picture first: the file you pick may be the logo that is about to be moved aside.
  const data = from.file ? fs.readFileSync(from.file) : from.data!;
  if (from.file && path.resolve(from.file).toLowerCase() === path.resolve(target).toLowerCase()) {
    await service.setLogoFile(circuitId, target);
    return { path: target, url: imageDataUrl(target, 600) };
  }
  const old = circuit.logo_file && fs.existsSync(circuit.logo_file) ? circuit.logo_file : '';
  const clash = fs.readdirSync(TOUR_LOGO_FOLDER).filter((f) => f.replace(/\.[^.]+$/, '').toLowerCase() === base.toLowerCase()).map((f) => path.join(TOUR_LOGO_FOLDER, f));
  for (const f of new Set([old, ...clash].filter(Boolean))) {
    if (path.dirname(f) !== TOUR_LOGO_FOLDER) continue; // never move a logo that lives somewhere else
    const bin = path.join(TOUR_LOGO_FOLDER, '_replaced');
    fs.mkdirSync(bin, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    fs.renameSync(f, path.join(bin, `${stamp} ${path.basename(f)}`));
  }
  fs.writeFileSync(target, data);
  await service.setLogoFile(circuitId, target);
  return { path: target, url: imageDataUrl(target, 600) };
}

export function registerCircuitHandlers() {
  ipcMain.handle('circuit:getAll', async () => {
    return service.getAll();
  });

  ipcMain.handle('circuit:get', async (_event, id) => {
    return service.getById(id);
  });

  ipcMain.handle('circuit:getGames', async (_event, circuitId) => {
    return service.getCircuitGames(circuitId);
  });

  ipcMain.handle('circuit:getTournaments', async (_event, circuitId) => {
    return service.getCircuitTournaments(circuitId);
  });

  ipcMain.handle('circuit:create', async (_event, data) => {
    return service.createCircuit(data);
  });

  ipcMain.handle('circuit:editGames', async (_event, data) => {
    return service.editCircuitGames(data);
  });

  ipcMain.handle('circuit:updateSetting', async (_event, circuitId, setting, value) => {
    return service.updateCircuitSetting(circuitId, setting, value);
  });

  // ── Logos ──
  // Every circuit's logo as a picture the page can show: { [circuitId]: dataUrl }.
  ipcMain.handle('circuit:logos', async () => {
    const out: Record<number, string> = {};
    for (const c of (await service.getAll()) as any[]) {
      const f = circuitLogoFile(c);
      if (f) out[c.id] = imageDataUrl(f, 600);
    }
    return out;
  });

  // A logo from a file you pick, a picture you copied (browser: right-click > Copy image), or a link.
  ipcMain.handle('circuit:importLogo', async (_event, circuitId: number, from: 'file' | 'clipboard' | 'url', url?: string) => {
    try {
      const id = Number(circuitId);
      if (from === 'url') {
        const got = await downloadLogo(url || '');
        return { success: true, ...(await saveCircuitLogo(id, got)) };
      }
      if (from === 'clipboard') {
        const img = clipboard.readImage();
        if (img.isEmpty()) return { success: false, message: 'There is no picture on the clipboard. Right-click the logo in your browser, choose Copy image, then try again.' };
        return { success: true, ...(await saveCircuitLogo(id, { data: img.toPNG(), ext: '.png' })) };
      }
      const win = BrowserWindow.getFocusedWindow();
      const opts = { title: 'Circuit logo', properties: ['openFile' as const], filters: [{ name: 'Logos', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg'] }] };
      const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      if (res.canceled || !res.filePaths.length) return { success: false, canceled: true, message: '' };
      return { success: true, ...(await saveCircuitLogo(id, { file: res.filePaths[0] })) };
    } catch (err: any) {
      return { success: false, message: err?.message || String(err) };
    }
  });

  ipcMain.handle('circuit:removeLogo', async (_event, circuitId: number) => {
    await service.setLogoFile(Number(circuitId), null);
    return { success: true };
  });

  ipcMain.handle('circuit:saveQualifierTier', async (_event, data) => service.saveQualifierTier(data));

  ipcMain.handle('circuit:getCircuitsForGame', async (_event, gameId) => {
    return service.getCircuitsForGame(gameId);
  });

  // ── Region rules ──
  ipcMain.handle('circuit:getRegionRules', async (_event, circuitId) => {
    return service.getRegionRules(circuitId);
  });

  ipcMain.handle('circuit:addRegionRule', async (_event, data) => {
    return service.addRegionRule(data);
  });

  ipcMain.handle('circuit:deleteRegionRule', async (_event, id) => {
    return service.deleteRegionRule(id);
  });

  ipcMain.handle('circuit:getRegions', async () => {
    return service.getRegions();
  });

  ipcMain.handle('circuit:addRegion', async (_event, name) => {
    return service.addRegion(name);
  });

  ipcMain.handle('circuit:deleteRegion', async (_event, name) => {
    return service.deleteRegion(name);
  });

  ipcMain.handle('circuit:editRegion', async (_event, oldName, newName) => {
    return service.editRegion(oldName, newName);
  });

  // ── Points config ──
  ipcMain.handle('circuit:getPointsConfig', async (_event, circuitId) => {
    return service.getPointsConfig(circuitId);
  });

  ipcMain.handle('circuit:addPointsConfig', async (_event, data) => {
    return service.addPointsConfig(data);
  });

  ipcMain.handle('circuit:deletePointsConfig', async (_event, id) => {
    return service.deletePointsConfig(id);
  });

  // ── Tier-level Auto-Qualify ──
  ipcMain.handle('circuit:getTierAutoQualify', async (_event, circuitId) => {
    return service.getTierAutoQualify(circuitId);
  });

  ipcMain.handle('circuit:setTierAutoQualify', async (_event, data) => {
    return service.setTierAutoQualify(data);
  });

  // ── Events in circuit ──
  ipcMain.handle('circuit:addEvent', async (_event, data) => {
    return service.addEventToCircuit(data);
  });

  ipcMain.handle('circuit:removeEvent', async (_event, circuitId, eventId) => {
    return service.removeEventFromCircuit(circuitId, eventId);
  });

  ipcMain.handle('circuit:editEvent', async (_event, data) => {
    return service.editEventInCircuit(data);
  });

  ipcMain.handle('circuit:getAvailableEvents', async (_event, circuitId, gameId) => {
    return service.getAvailableEvents(circuitId, gameId);
  });

  ipcMain.handle('circuit:getTiers', async (_event, circuitId) => {
    return service.getCircuitTiers(circuitId);
  });

  ipcMain.handle('circuit:pathPlayers', async (_event, circuitId) => qualificationService.pathPlayers(Number(circuitId)));
  // "Road to…": the deciding event's conditions, and the graphic you made from them.
  ipcMain.handle('circuit:roadPlan', async (_event, circuitId, eventId) => roadService.plan(Number(circuitId), eventId ? Number(eventId) : null));
  ipcMain.handle('circuit:roadLogo', async (_event, name) => roadService.eventLogo(String(name || '')));
  ipcMain.handle('circuit:roadLoad', async (_event, circuitId) => roadService.load(Number(circuitId)));
  ipcMain.handle('circuit:roadSave', async (_event, circuitId, state) => roadService.save(Number(circuitId), state));
  ipcMain.handle('circuit:playerPaths', async (_event, circuitId, slots, disc) => qualificationService.playerPaths(Number(circuitId), Number(slots) || 0, String(disc || '')));
  // Who can still enter a tour event: your settings (entrant list final / open, its region's players only).
  // Declined Finals spots and what they (and unusable direct spots) turned into.
  ipcMain.handle('circuit:transfers', async (_event, circuitId) => new CircuitService().getTransfers(Number(circuitId)));
  ipcMain.handle('circuit:setWaived', async (_event, circuitId, disc, on) => {
    const r = await new CircuitService().setWaived(Number(circuitId), String(disc), !!on);
    clearQualificationCache();
    return r;
  });
  // Results from brackets outside start.gg (Tonamel, Challonge, any pasted standings), matched to your players.
  ipcMain.handle('external:match', async (_event, text, gameId, site) => matchRows(parseStandings(String(text || '')), Number(gameId) || 0, site || 'other'));
  ipcMain.handle('external:challonge', async (_event, url, gameId) => {
    const r = await challongeStandings(String(url || ''));
    return { title: r.title, startAt: r.startAt, rows: await matchRows(r.rows, Number(gameId) || 0, 'challonge') };
  });
  ipcMain.handle('external:remember', async (_event, site, links) => rememberLinks(site || 'other', Array.isArray(links) ? links : []));
  // The Challonge API key: saved like the start.gg token; only "is one saved" ever goes back to the screen.
  ipcMain.handle('external:challongeKey', async (_event, value) => {
    if (value !== undefined) await setSecret('challonge', value ? String(value) : null);
    return { set: !!(await getSecret('challonge')) };
  });
  ipcMain.handle('circuit:pulse', async () => tourPulse());
  // Home → Registration deadlines.
  ipcMain.handle('circuit:deadlines', async (_event, refresh) => deadlines(!!refresh));
  ipcMain.handle('circuit:setDeadline', async (_event, tournamentId, patch) => setDeadline(Number(tournamentId), patch || {}));
  ipcMain.handle('circuit:mathCheck', async (_event, circuitId, slots) => qualificationService.mathCheck(Number(circuitId), Number(slots) || 0));
  // Only the entrant-list part of an event's entry settings (Road to…): 'final', 'open' or null = what start.gg says.
  ipcMain.handle('circuit:setEventList', async (_event, eventId, list) => {
    const cur = await getEntryRule(Number(eventId));
    await setEntryRule(Number(eventId), { ...cur, list: list === 'final' || list === 'open' ? list : undefined });
  });
  ipcMain.handle('circuit:setEventEntry', async (_event, eventId, rule) => setEntryRule(Number(eventId), rule || {}));
  ipcMain.handle('circuit:getQualificationOdds', async (_event, circuitId, slots, force) => {
    try {
      return await qualificationService.getOdds(circuitId, slots || 8, !!force);
    } catch (err: any) {
      console.error('Qualification odds failed:', err);
      return null;
    }
  });

  ipcMain.handle('circuit:writeGraphics', async (_event, circuitId) => {
    try {
      return { success: true, ...(await writeCircuitGraphics(circuitId)) };
    } catch (err: any) {
      return { success: false, message: err?.message || String(err) };
    }
  });

  ipcMain.handle('circuit:getPlayerTeam', async (_event, discriminator, gameId) => service.getPlayerTeam(discriminator, gameId));
  ipcMain.handle('circuit:setPlayerTeam', async (_event, discriminator, gameId, characters) => service.setPlayerTeam(discriminator, gameId, characters));

  ipcMain.handle('circuit:setPlayerRegion', async (_event, discriminator, region) => service.setPlayerRegion(discriminator, region));

  ipcMain.handle('circuit:characterNames', async (_event, gameName) => characterNamesWithArt(gameName));

  ipcMain.handle('circuit:exportGraphicData', async (_event, circuitId, data) => {
    return service.exportGraphicData(circuitId, data);
  });

  ipcMain.handle('circuit:getLeaderboard', async (_event, circuitId, gameId, region) => {
    return service.getLeaderboard(circuitId, gameId, region);
  });

  ipcMain.handle('circuit:exportLeaderboardData', async (_event, circuitId, players) => {
    return service.exportLeaderboardData(circuitId, players);
  });

  ipcMain.handle('circuit:createCustomEvent', async (_event, data) => {
    return service.createCustomEvent(data);
  });
}