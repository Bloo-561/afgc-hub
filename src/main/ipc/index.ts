// src/main/ipc/index.ts
import { ipcMain, shell, dialog, clipboard, BrowserWindow } from 'electron';
import fs from 'fs';
import type { AfgcApi, ImportRequest, JobRef, AppInfo } from '../../shared/api';
import { db } from '../db/database';
import { getUserVersion } from '../db/migrate';
import { createBackup, listBackups, restoreDatabase, getBackupDir } from '../db/backup';
import { getSettings, updateSettings, setSecret, getSecret } from '../settings';
import { jobs } from '../jobs';
import * as organizers from '../services/organizers.service';
import { seedingWorkbook } from '../services/seeding-export';
import { healthReport } from '../services/health.service';
import { log } from '../logger';
import * as dashboard from '../services/dashboard.service';
import * as tournaments from '../services/tournament.service';
import * as importer from '../services/import.service';
import * as games from '../services/games.service';
import { VISIBLE_COUNTS_SQL } from '../services/visibility';
import * as players from '../services/player.service';
import { rankingsService, invalidateRankingCache } from '../rating/rankings.service';
import { registerCircuitHandlers } from './circuit';
import { clearQualificationCache } from '../services/qualification.service';
import { registerTop8Handlers } from './top8';
import { registerUpcomingHandlers } from './upcoming';
import { registerStudioHandlers } from './studio';
import { registerLiquipediaHandlers } from './liquipedia';
import { registerLegacyHandlers } from './legacy';

export interface IpcContext {
  ready: Promise<void>;
  userDataPath: string;
  version: string;
  reopenDatabase(): Promise<void>;
  broadcast(channel: string, payload: unknown): void;
}

let ctx: IpcContext;

function friendly(err: any): string {
  const msg = String(err?.message || err || 'Something went wrong');
  if (/SQLITE_BUSY/.test(msg)) return 'The database is busy — try again in a moment.';
  return msg;
}

/** Registers every method of one API namespace as "<ns>:<method>". */
function expose<K extends keyof AfgcApi>(ns: K, impl: AfgcApi[K]) {
  for (const [method, fn] of Object.entries(impl as Record<string, (...a: any[]) => any>)) {
    ipcMain.handle(`${ns}:${method}`, async (_event, ...args) => {
      await ctx.ready;
      // The window can still ask for data while the app is closing.
      if (!db.isOpen) throw new Error('The app is closing.');
      try {
        return await fn(...args);
      } catch (err) {
        log(`IPC ${ns}:${method} failed: ${(err as Error)?.stack || err}`);
        throw new Error(friendly(err));
      }
    });
  }
}

async function markImported() {
  await db.run(`INSERT OR REPLACE INTO config (key, value) VALUES ('data.lastImportAt', ?)`, [String(Math.floor(Date.now() / 1000))]);
}

/** Queues a ratings rebuild for the games touched by an import. */
export async function queueRatings(gameIds: number[] | 'all', reason = 'Update rankings'): Promise<JobRef | null> {
  if (gameIds !== 'all' && !gameIds.length) return null;
  const job = jobs.start({ kind: 'ratings', title: reason, lane: 'local', changes: ['rankings', 'players'] }, async (c) => {
    if (gameIds === 'all') {
      const r = await rankingsService.recomputeAll((done, total, name) => c.progress(done, total, done < total ? `Rating ${name}` : 'Done'), c.signal);
      c.log(`Rated ${r.players.toLocaleString()} players across ${r.games} games in ${(r.ms / 1000).toFixed(1)}s`);
      return r;
    }
    const roots = new Set<number>();
    for (const g of gameIds) {
      const canon = await db.get<{ c: number }>(`SELECT canonical_startgg_id c FROM game_aliases WHERE alias_startgg_id = ?`, [g]);
      roots.add(canon?.c ?? g);
    }
    const list = [...roots];
    let i = 0;
    for (const g of list) {
      const name = (await db.get<{ name: string }>(`SELECT name FROM games WHERE startgg_id = ?`, [g]))?.name || `game ${g}`;
      c.progress(i++, list.length, `Rating ${name}`);
      const r = await rankingsService.recomputeGame(g, c.signal);
      c.log(`${name}: ${r.players.toLocaleString()} players from ${r.sets.toLocaleString()} sets`);
    }
    await db.run(`INSERT OR REPLACE INTO config (key, value) VALUES ('ratings.computedAt', ?)`, [String(Math.floor(Date.now() / 1000))]);
    c.progress(list.length, list.length, 'Rankings updated');
  });
  return { jobId: job.id };
}

async function afterImport(affected: number[]) {
  await markImported();
  const settings = await getSettings();
  if (settings.autoRecompute && affected.length) await queueRatings(affected);
}

function startImportJob(title: string, run: (c: Parameters<Parameters<typeof jobs.start>[1]>[0]) => Promise<{ affectedGames: number[] }>): JobRef {
  const job = jobs.start({ kind: 'import', title, lane: 'startgg', changes: ['tournaments', 'players', 'games', 'circuits'] }, async (c) => {
    const r = await run(c);
    await afterImport(r.affectedGames);
    clearQualificationCache();
    return r;
  });
  return { jobId: job.id };
}

/** Checks followed organizers (all, or one) for new tournaments, as an import job. */
export function queueFollowCheck(id?: number): JobRef {
  return startImportJob(id == null ? 'Check followed organizers' : 'Check organizer', (c) => organizers.checkFollows(c, id));
}
/** The daily check (at startup and every few hours while open): only when one is due. */
export async function followCheckIfDue(): Promise<void> {
  if (await organizers.followsDue()) queueFollowCheck();
}

async function appInfo(): Promise<AppInfo> {
  const counts = (await db.get<any>(VISIBLE_COUNTS_SQL))!;
  const reportRow = await db.get<{ value: string }>(`SELECT value FROM config WHERE key = 'migration.lastReport'`);
  const dismissed = await db.get<{ value: string }>(`SELECT value FROM config WHERE key = 'migration.reportDismissed'`);
  let report = null;
  try {
    const parsed = reportRow ? JSON.parse(reportRow.value) : null;
    if (parsed && (!dismissed || Number(dismissed.value) < parsed.ranAt)) report = parsed;
  } catch {
    report = null;
  }
  let size = 0;
  try {
    size = fs.statSync(db.path).size;
  } catch {
    /* ignore */
  }
  return {
    version: ctx.version,
    dbPath: db.path,
    dbSizeBytes: size,
    userDataPath: ctx.userDataPath,
    backupDir: getBackupDir(),
    platform: process.platform,
    schemaVersion: await getUserVersion(),
    migrationReport: report,
    counts,
  };
}

export function registerIpc(context: IpcContext) {
  ctx = context;
  jobs.setBroadcaster(ctx.broadcast);

  expose('app', {
    info: appInfo,
    openExternal: async (url) => {
      if (/^https?:\/\//i.test(url)) await shell.openExternal(url);
    },
    openPath: async (p) => {
      await shell.openPath(p);
    },
    dismissMigrationReport: async () => {
      await db.run(`INSERT OR REPLACE INTO config (key, value) VALUES ('migration.reportDismissed', ?)`, [String(Math.floor(Date.now() / 1000))]);
    },
    saveTextFile: async (defaultName, content, filters) => {
      const win = BrowserWindow.getFocusedWindow();
      const res = await dialog.showSaveDialog(win!, { defaultPath: defaultName, filters: filters || [{ name: 'Text', extensions: ['txt', 'csv'] }] });
      if (res.canceled || !res.filePath) return null;
      fs.writeFileSync(res.filePath, content, 'utf8');
      return res.filePath;
    },
    copyText: async (text) => clipboard.writeText(text),
    saveSeedingSheet: async (result) => {
      const win = BrowserWindow.getFocusedWindow();
      const safe = `${result.tournamentName} ${result.eventName}`.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
      const res = await dialog.showSaveDialog(win!, { defaultPath: `${safe || 'Event'} Seeding Chart.xlsx`, filters: [{ name: 'Spreadsheet (Google Sheets / Excel)', extensions: ['xlsx'] }] });
      if (res.canceled || !res.filePath) return null;
      fs.writeFileSync(res.filePath, await seedingWorkbook(result));
      shell.showItemInFolder(res.filePath);
      return res.filePath;
    },
  });

  expose('settings', {
    get: getSettings,
    update: updateSettings,
    setToken: async (kind, token) => {
      await setSecret(kind, token);
      ctx.broadcast('data:changed', { scope: ['settings'] });
      return getSettings();
    },
    testStartgg: async () => {
      const client = await importer.startgg();
      if (!client.hasToken) return { ok: false, message: 'No token saved yet.' };
      const me = await client.currentUser();
      return { ok: true, message: me?.player?.gamerTag ? `Connected as ${me.player.gamerTag}` : 'Token works' };
    },
    adoptLegacyTokens: async (tokens) => {
      if (tokens.startgg && !(await getSecret('startgg'))) await setSecret('startgg', tokens.startgg);
      if (tokens.liquipedia && !(await getSecret('liquipedia'))) await setSecret('liquipedia', tokens.liquipedia);
      if (tokens.blockedGames?.length) {
        const n = await games.adoptLegacyBlockedNames(tokens.blockedGames);
        log(`Adopted the old block list: ${tokens.blockedGames.length} names, ${n} known games newly blocked`);
      }
      return getSettings();
    },
  });

  expose('jobs', {
    list: async () => jobs.list(),
    cancel: async (id) => jobs.cancel(id),
    clearFinished: async () => jobs.clearFinished(),
  });

  expose('dashboard', {
    overview: dashboard.overview,
    weekDigest: dashboard.weekDigest,
    health: () => healthReport(),
    search: dashboard.search,
  });

  // Direct edits announce themselves so every open screen (list, dashboard,
  // sidebar badges) refreshes, the same way finished jobs do.
  const changed = (...scope: Array<'tournaments' | 'players' | 'games' | 'rankings' | 'circuits'>) => ctx.broadcast('data:changed', { scope });

  expose('tournaments', {
    list: tournaments.listTournaments,
    get: tournaments.getTournament,
    standings: tournaments.eventStandings,
    sets: tournaments.eventSets,
    setFinalized: async (id, finalized) => {
      const r = await tournaments.setFinalized(id, finalized);
      changed('tournaments');
      return r;
    },
    setRegion: async (id, region) => {
      const r = await tournaments.setRegion(id, region);
      changed('tournaments');
      return r;
    },
    link: async (id, parentId, exact) => {
      const r = await tournaments.linkTournament(id, parentId, !!exact);
      changed('tournaments');
      return r;
    },
    swapMain: async (sideId) => {
      const r = await tournaments.swapMain(sideId);
      changed('tournaments');
      return r;
    },
    dismissSideSuggestion: async (id) => {
      const r = await tournaments.dismissSideSuggestion(id);
      changed('tournaments');
      return r;
    },
    sideBrackets: () => tournaments.sideBrackets(),
    linkCandidates: (id) => tournaments.linkCandidates(id),
    remove: async (id) => {
      const r = await tournaments.removeTournament(id);
      invalidateRankingCache();
      changed('tournaments', 'rankings', 'players', 'circuits');
      return r;
    },
    removeEvent: async (id) => {
      const r = await tournaments.removeEvent(id);
      invalidateRankingCache();
      changed('tournaments', 'rankings', 'players', 'circuits');
      return r;
    },
    setEventTier: async (eventId, tier, type) => {
      const r = await tournaments.setEventTier(eventId, tier, type);
      if (r.gameId) await afterImport([r.gameId]);
      changed('tournaments', 'rankings');
      return { ok: r.ok, message: r.message };
    },
    setEventGame: async (eventId, gameId) => {
      const r = await tournaments.setEventGame(eventId, gameId);
      await afterImport([gameId]);
      changed('tournaments', 'games');
      return r;
    },
  });

  expose('importer', {
    preview: importer.previewTournament,
    importTournaments: async (requests: ImportRequest[]) =>
      startImportJob(requests.length === 1 ? `Import ${requests[0].slug.replace(/^tournament\//, '')}` : `Import ${requests.length} tournaments`, (c) =>
        importer.importMany(requests, c)
      ),
    refreshTournament: async (id) => {
      const t = await db.get<{ slug: string; name: string }>(`SELECT slug, name FROM tournaments WHERE tournament_id = ?`, [id]);
      if (!t?.slug || t.slug.startsWith('custom_')) throw new Error('Custom tournaments have nothing to refresh on start.gg');
      const events = await db.all<{ event_id: number }>(`SELECT event_id FROM events WHERE tournament_id = ?`, [id]);
      // Its side tournaments are refreshed with it.
      const sides = await db.all<{ tournament_id: number; slug: string }>(
        `SELECT tournament_id, slug FROM tournaments WHERE parent_id = ? AND slug IS NOT NULL AND slug NOT LIKE 'custom_%'`,
        [id]
      );
      const requests = [{ slug: t.slug, eventIds: events.map((e) => e.event_id) }];
      for (const side of sides) {
        const ev = await db.all<{ event_id: number }>(`SELECT event_id FROM events WHERE tournament_id = ?`, [side.tournament_id]);
        if (ev.length) requests.push({ slug: side.slug, eventIds: ev.map((e) => e.event_id) });
      }
      return startImportJob(`Refresh ${t.name}`, (c) => importer.importMany(requests, c));
    },
    refreshEvent: async (eventId) => {
      const row = await db.get<{ slug: string; tname: string; ename: string }>(
        `SELECT t.slug, t.name tname, e.name ename FROM events e JOIN tournaments t ON t.tournament_id = e.tournament_id WHERE e.event_id = ?`,
        [eventId]
      );
      if (!row?.slug || row.slug.startsWith('custom_')) throw new Error('Custom events have nothing to refresh on start.gg');
      return startImportJob(`Refresh ${row.tname} › ${row.ename}`, (c) => importer.importMany([{ slug: row.slug, eventIds: [eventId] }], c));
    },
    updateUnfinished: async () => startImportJob('Update results', (c) => importer.updateUnfinished(c)),
    discover: (q) => importer.discover(q),
    seedEvent: importer.seedEvent,
  });

  // Followed organizers (import window → Follow an organizer).
  const follow = (fn: (...a: any[]) => Promise<unknown>) => async (_e: unknown, ...args: any[]) => {
    await ctx.ready;
    try {
      return await fn(...args);
    } catch (err) {
      log(`IPC organizers failed: ${(err as Error)?.stack || err}`);
      throw new Error(friendly(err));
    }
  };
  ipcMain.handle('organizers:lookup', follow((link: string) => organizers.lookupOrganizer(link)));
  ipcMain.handle('organizers:list', follow(() => organizers.listFollows()));
  ipcMain.handle(
    'organizers:follow',
    follow(async (link: string, nameFilter: string, type: string) => {
      const f = await organizers.followOrganizer(link, nameFilter || '', type ?? 'Weekly');
      return { follow: f, job: queueFollowCheck(f.id) };
    })
  );
  ipcMain.handle('organizers:update', follow(async (id: number, patch: { nameFilter?: string; type?: string }) => organizers.updateFollow(id, patch)));
  ipcMain.handle('organizers:unfollow', follow(async (id: number) => organizers.unfollow(id)));
  ipcMain.handle('organizers:check', follow(async (id?: number) => queueFollowCheck(id)));

  // Circuits screen: re-pull every started-but-unfinished tour event.
  ipcMain.handle('importer:refreshCircuit', async (_event, circuitId: number) => {
    await ctx.ready;
    const circuit = await db.get<{ name: string }>(`SELECT name FROM circuits WHERE id = ?`, [circuitId]);
    const requests = await importer.circuitRefreshRequests(circuitId);
    if (!requests.length) return { jobId: null, tournaments: 0, events: 0 };
    const ref = startImportJob(`Update ${circuit?.name || 'circuit'} results`, (c) => importer.importMany(requests, c));
    return { ...ref, tournaments: requests.length, events: requests.reduce((n, r) => n + r.eventIds.length, 0) };
  });

  expose('games', {
    list: games.listGames,
    detail: games.gameDetail,
    setStatus: async (ids, status, options) => {
      const settings = await getSettings();
      // Blocking removes the game's data, so back up first when there is any.
      if (status === 'blocked' && settings.autoBackup && ids.length) {
        const has = await db.get(`SELECT 1 FROM events WHERE game_id IN (${ids.map(() => '?').join(',')}) LIMIT 1`, ids.map(Number));
        if (has) await createBackup('before-block');
      }
      const r = await games.setGameStatus(ids, status, options);
      ctx.broadcast('data:changed', { scope: ['games', 'tournaments', 'rankings', 'players'] });
      if (status === 'active') await queueRatings(ids, 'Rate newly tracked games');
      return r;
    },
    decideNew: async (gameId, name, decision) => {
      const r = await games.decideNewGame(gameId, name, decision);
      ctx.broadcast('data:changed', { scope: ['games', 'tournaments', 'rankings', 'players'] });
      return r;
    },
    blockTournament: async (id, name) => {
      const settings = await getSettings();
      if (settings.autoBackup && (await db.get(`SELECT 1 FROM events WHERE tournament_id = ? LIMIT 1`, [Number(id)]))) await createBackup('before-block');
      const r = await games.blockTournament(id, name);
      ctx.broadcast('data:changed', { scope: ['games', 'tournaments', 'rankings', 'players'] });
      return r;
    },
    unblockTournament: async (id) => games.unblockTournament(id),
    blockedTournaments: () => games.blockedTournaments(),
    update: async (id, patch) => {
      const r = await games.updateGame(id, patch);
      ctx.broadcast('data:changed', { scope: ['games', 'tournaments', 'rankings'] });
      return r;
    },
    setAlias: async (aliasId, canonicalId) => {
      const r = await games.setAlias(aliasId, canonicalId);
      ctx.broadcast('data:changed', { scope: ['games', 'tournaments', 'rankings', 'players'] });
      await queueRatings(canonicalId ? [canonicalId] : [aliasId], 'Rebuild merged game');
      return r;
    },
    linkSuggestions: games.linkSuggestions,
    linkGroups: async (groups) => {
      const r = await games.linkGroups(groups);
      ctx.broadcast('data:changed', { scope: ['games', 'tournaments', 'rankings', 'players'] });
      if (groups.length) await queueRatings(groups.map((g) => g.canonicalId), 'Rebuild linked games');
      return r;
    },
    searchStartgg: games.searchStartggGames,
    add: async (id, name) => {
      const r = await games.addGame(id, name);
      ctx.broadcast('data:changed', { scope: ['games'] });
      return r;
    },
    refreshFromStartgg: async (id) => {
      const r = await games.refreshGame(id);
      ctx.broadcast('data:changed', { scope: ['games'] });
      return r;
    },
    fetchMissingLogos: async () => {
      const job = jobs.start({ kind: 'logos', title: 'Fetch game logos', lane: 'startgg', changes: ['games'] }, async (c) => {
        const list = await db.all<{ startgg_id: number; name: string }>(
          `SELECT startgg_id, name FROM games WHERE status = 'active' AND (logo_url IS NULL OR logo_url = '')`
        );
        const client = await importer.startgg();
        for (let i = 0; i < list.length; i++) {
          if (c.isCancelled()) break;
          c.progress(i, list.length, list[i].name);
          try {
            await importer.syncGameDetails(list[i].startgg_id, client, c.signal);
          } catch (e) {
            c.log(`✖ ${list[i].name}: ${(e as Error).message}`);
          }
        }
        c.progress(list.length, list.length, 'Logos updated');
      });
      return { jobId: job.id };
    },
    pickFolder: async () => {
      const win = BrowserWindow.getFocusedWindow();
      const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'], title: 'Choose a folder' });
      return r.canceled ? null : r.filePaths[0] || null;
    },
    downloadImages: games.downloadImages,
  });

  expose('players', {
    list: players.listPlayers,
    profile: players.playerProfile,
    update: async (d, patch) => {
      const r = await players.updatePlayer(d, patch);
      ctx.broadcast('data:changed', { scope: ['players', 'rankings'] });
      return r;
    },
    clearOverrides: players.clearOverrides,
    merge: async (source, target) => {
      const settings = await getSettings();
      if (settings.autoBackup) await createBackup('before-merge');
      const r = await players.mergePlayers(source, target);
      if (r.ok && r.affectedGames?.length) await queueRatings(r.affectedGames, 'Update rankings after merge');
      ctx.broadcast('data:changed', { scope: ['players', 'rankings', 'circuits'] });
      return { ok: r.ok, message: r.message };
    },
    refresh: async (d) => {
      const r = await players.refreshPlayer(d);
      ctx.broadcast('data:changed', { scope: ['players', 'rankings'] });
      return r;
    },
    refreshMany: async (scope) => {
      const job = jobs.start({ kind: 'profiles', title: 'Refresh player profiles', lane: 'startgg', changes: ['players', 'rankings'] }, async (c) => {
        const list = await players.playersToRefresh(scope);
        let ok = 0;
        for (let i = 0; i < list.length; i++) {
          if (c.isCancelled()) break;
          c.progress(i, list.length, `Profile ${i + 1} of ${list.length}`);
          try {
            if ((await players.refreshPlayer(list[i], c.signal)).ok) ok++;
          } catch (e: any) {
            if (e?.kind === 'cancelled' || e?.kind === 'auth' || e?.kind === 'notoken') throw e;
          }
        }
        c.progress(list.length, list.length, `Updated ${ok} of ${list.length} profiles`);
        return { updated: ok, total: list.length };
      });
      return { jobId: job.id };
    },
    setMain: players.setMain,
  });

  expose('rankings', {
    games: () => rankingsService.ratedGames(),
    list: (q) => rankingsService.list(q),
    player: (g, d) => rankingsService.playerDetail(g, d),
    headToHead: (g, a, b) => rankingsService.headToHead(g, a, b),
    recompute: async (gameId) => (await queueRatings(gameId ? [gameId] : 'all', gameId ? 'Rebuild rankings' : 'Rebuild all rankings'))!,
    status: () => rankingsService.status(),
    topByGame: (limit, count) => rankingsService.topByGame(limit, count),
    seed: (g, entrants) => rankingsService.seed(g, entrants),
  });

  expose('backups', {
    list: async () => listBackups(),
    create: () => createBackup('manual'),
    restore: async (file) => {
      await restoreDatabase(file, ctx.reopenDatabase);
      invalidateRankingCache();
      ctx.broadcast('data:changed', { scope: ['all'] });
      return { ok: true, message: 'Database restored. Your previous database was backed up first.' };
    },
    exportTo: async () => {
      const win = BrowserWindow.getFocusedWindow();
      const d = new Date().toISOString().slice(0, 10);
      const r = await dialog.showSaveDialog(win!, { defaultPath: `afgc_backup_${d}.db`, filters: [{ name: 'AFGC database', extensions: ['db'] }] });
      if (r.canceled || !r.filePath) return null;
      await createBackup('export', r.filePath);
      return r.filePath;
    },
    importFrom: async () => {
      const win = BrowserWindow.getFocusedWindow();
      const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'AFGC database', extensions: ['db', 'sqlite'] }] });
      if (r.canceled || !r.filePaths[0]) return { ok: false, message: 'Cancelled' };
      await restoreDatabase(r.filePaths[0], ctx.reopenDatabase);
      invalidateRankingCache();
      ctx.broadcast('data:changed', { scope: ['all'] });
      return { ok: true, message: 'Database imported. Your previous database was backed up first.' };
    },
    openFolder: async () => {
      await shell.openPath(getBackupDir());
    },
  });

  expose('maintenance', {
    reimportAll: async () => {
      const settings = await getSettings();
      if (settings.autoBackup) await createBackup('before-reimport');
      const rows = await db.all<{ tournament_id: number; slug: string }>(
        `SELECT tournament_id, slug FROM tournaments WHERE COALESCE(is_custom, 0) = 0 AND slug LIKE 'tournament/%' ORDER BY start_at`
      );
      const requests: ImportRequest[] = [];
      for (const r of rows) {
        const ev = await db.all<{ event_id: number }>(
          `SELECT e.event_id FROM events e LEFT JOIN games g ON g.startgg_id = e.game_id WHERE e.tournament_id = ? AND COALESCE(g.status, 'active') <> 'blocked'`,
          [r.tournament_id]
        );
        if (ev.length) requests.push({ slug: r.slug, eventIds: ev.map((e) => e.event_id) });
      }
      return startImportJob(`Re-import ${requests.length} tournaments`, (c) => importer.importMany(requests, c));
    },
    compact: async () => {
      const before = fs.statSync(db.path).size;
      await db.exec('VACUUM');
      const after = fs.statSync(db.path).size;
      return { ok: true, message: `Compacted ${(before / 1e6).toFixed(1)} MB → ${(after / 1e6).toFixed(1)} MB` };
    },
    remapPlaceholderEvents: async () => {
      const { MIGRATIONS } = await import('../db/schema');
      const lines: string[] = [];
      await MIGRATIONS.find((m) => m.version === 6)!.up({ db, log: (l) => lines.push(l) });
      ctx.broadcast('data:changed', { scope: ['tournaments', 'games'] });
      return { ok: true, message: lines.join('\n') || 'Nothing to fix' };
    },
  });

  // The circuit / Top 8 / Liquipedia handlers register themselves with
  // ipcMain.handle; make them wait for the database like everything else.
  const original = ipcMain.handle.bind(ipcMain);
  (ipcMain as any).handle = (channel: string, listener: (...a: any[]) => any) =>
    original(channel, async (...args: any[]) => {
      await ctx.ready;
      return listener(...args);
    });
  try {
    registerCircuitHandlers();
    registerTop8Handlers();
    registerUpcomingHandlers();
    registerStudioHandlers();
    registerLiquipediaHandlers();
    registerLegacyHandlers();
  } finally {
    (ipcMain as any).handle = original;
  }
}
