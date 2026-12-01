// src/main/ipc/liquipedia.ts
import { ipcMain } from 'electron';
import { LiquipediaService } from '../services/liquipedia.service';
import { getSecret, setSecret } from '../settings';
import { probeLiquipedia } from '../services/liquipedia-probe';
import { syncLiquipediaTiers } from '../services/liquipedia-tiers';
import { tierReport } from '../rating/tiers';
import { confirmPlayer, linkPlayer, playerIdentity, syncLiquipediaPlayers, unlinkPlayer } from '../services/liquipedia-players';

let cached: { token: string; service: LiquipediaService } | null = null;

// The token lives in the encrypted settings store (Settings → Liquipedia).
async function service(): Promise<LiquipediaService> {
  const token = (await getSecret('liquipedia')) || '';
  if (!cached || cached.token !== token) cached = { token, service: new LiquipediaService(token) };
  return cached.service;
}

export function registerLiquipediaHandlers() {
  // Settings → event tiers from bracket strength (counts, and where they disagree with Liquipedia).
  ipcMain.handle('liquipedia:tierReport', async () => tierReport());

  // Settings → "Get tiers from Liquipedia": tiers and types for your events.
  ipcMain.handle('liquipedia:syncTiers', async () => {
    try {
      return await syncLiquipediaTiers((await getSecret('liquipedia')) || '');
    } catch (err) {
      throw new Error((err as Error)?.message || String(err));
    }
  });

  // Settings → "Get players from Liquipedia": real names, teams, nationality, socials.
  ipcMain.handle('liquipedia:syncPlayers', async () => {
    try {
      return await syncLiquipediaPlayers((await getSecret('liquipedia')) || '');
    } catch (err) {
      throw new Error((err as Error)?.message || String(err));
    }
  });
  // Player window → Liquipedia section.
  ipcMain.handle('liquipedia:playerIdentity', async (_e, d: string) => playerIdentity(d));
  ipcMain.handle('liquipedia:linkPlayer', async (_e, d: string, page: string) => {
    try {
      return await linkPlayer(d, page);
    } catch (err) {
      throw new Error((err as Error)?.message || String(err));
    }
  });
  ipcMain.handle('liquipedia:unlinkPlayer', async (_e, d: string) => unlinkPlayer(d));
  ipcMain.handle('liquipedia:confirmPlayer', async (_e, d: string) => confirmPlayer(d));

  // Settings → "Check Liquipedia": sample calls saved to liquipedia-probe.json.
  ipcMain.handle('liquipedia:probe', async () => {
    try {
      return await probeLiquipedia((await getSecret('liquipedia')) || '');
    } catch (err) {
      throw new Error((err as Error)?.message || String(err));
    }
  });

  ipcMain.handle('liquipedia:getToken', async () => {
    return (await getSecret('liquipedia')) ? '••••' : '';
  });

  ipcMain.handle('liquipedia:setToken', async (_event, token) => {
    await setSecret('liquipedia', token || null);
    return { success: true };
  });

  ipcMain.handle('liquipedia:matchEvent', async (_event, name, date, game) => {
    return (await service()).matchEvent(name, date, game);
  });

  ipcMain.handle('liquipedia:matchPlayer', async (_event, name, country) => {
    return (await service()).matchPlayer(name, country);
  });

  ipcMain.handle('liquipedia:enrichEvent', async (_event, eventId, eventName, startAt, gameName) => {
    return (await service()).enrichEvent(eventId, eventName, startAt, gameName);
  });

  ipcMain.handle('liquipedia:enrichPlayer', async (_event, discriminator, gamertag, country) => {
    return (await service()).enrichPlayer(discriminator, gamertag, country);
  });

  ipcMain.handle('liquipedia:crossReferenceEvents', async () => {
    return (await service()).crossReferenceAllEvents();
  });

  ipcMain.handle('liquipedia:crossReferencePlayers', async () => {
    return (await service()).crossReferenceAllPlayers();
  });

  ipcMain.handle('liquipedia:getEvent', async (_event, name) => {
    return (await service()).getEvent(name);
  });

  ipcMain.handle('liquipedia:getEventsByDate', async (_event, startDate, endDate) => {
    return (await service()).getEventsByDate(startDate, endDate);
  });

  ipcMain.handle('liquipedia:getPlayer', async (_event, name) => {
    return (await service()).getPlayer(name);
  });

  ipcMain.handle('liquipedia:getPlacements', async (_event, eventName) => {
    return (await service()).getPlacements(eventName);
  });

  ipcMain.handle('liquipedia:getTierWeight', async (_event, tier) => {
    return (await service()).getTierWeight(tier);
  });

  // ── Enrich a single tournament's events ──
  ipcMain.handle('liquipedia:enrichTournament', async (_event, tournamentId) => {
    try {
      const result = await (await service()).enrichTournamentEvents(tournamentId);
      return {
        success: true,
        message: `Enriched ${result.matched}/${result.total} events with Liquipedia tiers`,
        ...result,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return { success: false, message: errorMessage };
    }
  });
}