// src/main/ipc/upcoming.ts
//
// Upcoming Event graphic: "upcoming:<method>" channels.
import { BrowserWindow, dialog, ipcMain, shell } from 'electron';
import fs from 'fs';
import { log } from '../logger';
import {
  exportUpcoming,
  forgetUpcoming,
  getWeekend,
  loadUpcoming,
  recentUpcoming,
  saveUpcoming,
  saveWeekend,
  upcomingAssets,
  upcomingStatics,
  upcomingGameList,
  upcomingAutoFeatured,
  upcomingDefaultFeatured,
  upcomingNewGame,
  UPCOMING_EXPORTS,
} from '../services/upcoming.service';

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

export function registerUpcomingHandlers() {
  handle('upcoming:load', (input: string, opts?: { refresh?: boolean; sources?: string[] }) => loadUpcoming(input, opts || {}));
  handle('upcoming:save', (state) => saveUpcoming(state));
  handle('upcoming:recent', () => recentUpcoming());
  handle('upcoming:weekendGet', () => getWeekend());
  handle('upcoming:weekendSave', (settings) => saveWeekend(settings));
  handle('upcoming:forget', (slug: string) => forgetUpcoming(slug));
  handle('upcoming:assets', (paths: string[]) => upcomingAssets(paths || []));
  handle('upcoming:statics', (countryCode?: string) => upcomingStatics(countryCode));
  handle('upcoming:gameList', () => upcomingGameList());
  handle('upcoming:autoFeatured', (list) => upcomingAutoFeatured(Array.isArray(list) ? list : []));
  handle('upcoming:defaultFeatured', (t, list) => upcomingDefaultFeatured(t || { name: '', startAt: null }, Array.isArray(list) ? list : []));
  handle('upcoming:newGame', (slug: string, name: string, order: number) => upcomingNewGame(String(slug || ''), String(name || ''), Number(order) || 0));
  handle('upcoming:export', (title: string, pages, startAt, timezone) => exportUpcoming(title, pages || [], startAt, timezone));
  handle('upcoming:openFolder', async (target?: string) => {
    const dir = target && fs.existsSync(target) ? target : UPCOMING_EXPORTS;
    fs.mkdirSync(dir, { recursive: true });
    await shell.openPath(dir);
  });
  handle('upcoming:pickImage', async (startDir?: string) => {
    const win = BrowserWindow.getFocusedWindow();
    const opts = {
      defaultPath: startDir || undefined,
      properties: ['openFile' as const],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    return res.canceled || !res.filePaths.length ? null : res.filePaths[0];
  });
}
