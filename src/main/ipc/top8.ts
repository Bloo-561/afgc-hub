// src/main/ipc/top8.ts
import { app, ipcMain } from 'electron';
import path from 'path';
import { Top8Service } from '../services/top8.service';
import { writeTop8Graphics } from '../services/graphics.service';
import { GRAPHICS_ASSETS } from '../services/circuit.service';
import { lookupFlags, flagDataUrl } from '../services/flags';
import { getSettings } from '../settings';

const top8Service = new Top8Service();

export function registerTop8Handlers() {
  ipcMain.handle('top8:getPhases', async (_event, eventId) => {
    return top8Service.getPhases(eventId);
  });

  ipcMain.handle('top8:getPlayersForPhase', async (_event, eventId, phaseName, phaseGroup) => {
    return top8Service.getPlayersForPhase(eventId, phaseName, phaseGroup);
  });

  ipcMain.handle('top8:getCharacters', async (_event, gameId) => {
    return top8Service.getCharacters(gameId);
  });

  ipcMain.handle('top8:getPlayerCharacterForEvent', async (_event, discriminator, eventId, gameId) => {
    return top8Service.getPlayerCharacterForEvent(discriminator, eventId, gameId);
  });

  ipcMain.handle('top8:getEventStandings', async (_event, eventId) => {
    return top8Service.getEventStandings(eventId);
  });

  ipcMain.handle('top8:getPointsForEvent', async (_event, circuitId, eventId) => {
    return top8Service.getPointsForEvent(circuitId, eventId);
  });

  ipcMain.handle('top8:exportTop8', async (_event, data) => {
    return top8Service.exportTop8(data);
  });

  ipcMain.handle('top8:exportResults', async (_event, data) => {
    return top8Service.exportResults(data);
  });

  ipcMain.handle('top8:getBracketSlots', async (_event, eventId, phaseName, phaseGroup) => {
    try {
      return await top8Service.getBracketSlots(eventId, phaseName, phaseGroup);
    } catch {
      return null;
    }
  });

  ipcMain.handle('top8:writeGraphics', async (_event, data) => {
    try {
      return { success: true, ...(await writeTop8Graphics(data)) };
    } catch (err: any) {
      return { success: false, message: err?.message || String(err) };
    }
  });

  ipcMain.handle('top8:getPostContext', async (_event, eventId) => {
    return top8Service.getPostContext(eventId);
  });

  ipcMain.handle('top8:saveHashtags', async (_event, data) => {
    return top8Service.saveHashtags(data);
  });

  // Flags for a list of countries: emoji for posts, a file path for graphics
  // exports, and a picture to show in the window.
  ipcMain.handle('top8:flags', async (_event, countries: string[]) => {
    return lookupFlags(countries || [], await flagFolders()).map((f) => ({ ...f, image: flagDataUrl(f.path) }));
  });

  ipcMain.handle('top8:getGameLogo', async (_event, gameAbbr) => {
    return top8Service.getGameLogo(gameAbbr);
  });
}
/** Your flags folder first, then the usual AFGC assets folder, then the app's own copy. */
export async function flagFolders(): Promise<string[]> {
  const { flagsFolder } = await getSettings();
  return [
    flagsFolder,
    path.join(GRAPHICS_ASSETS, 'flags'),
    path.join(app.getAppPath(), 'resources', 'flags'),
  ].filter(Boolean);
}
