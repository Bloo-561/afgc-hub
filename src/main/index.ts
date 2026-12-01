// src/main/index.ts
import { app, BrowserWindow, dialog, shell, Menu } from 'electron';
import path from 'path';
import fs from 'fs';
import { db } from './db/database';
import { migrate } from './db/migrate';
import { setBackupDir, createBackup, listBackups } from './db/backup';
import { registerIpc, queueRatings, followCheckIfDue } from './ipc';
import { jobs } from './jobs';
import { initLogger, log, logFile } from './logger';
import { rankingsService } from './rating/rankings.service';
import { getSettings, getSecret, setSecret } from './settings';

const isDev = !app.isPackaged && process.argv.includes('--dev');
const DEV_URL = process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5173';

// Where the database lives:
//  1. AFGC_DATA_DIR (tests).
//  2. Portable mode: a folder named "AFGC-Data" next to the .exe. Put the exe
//     and that folder on a USB stick and your data travels with it. The first
//     time, it is filled with a copy of the database from this PC.
//  3. Otherwise %APPDATA%\afgc-electron, whatever the app is called or however
//     it was launched, so npm start and the .exe share one database.
const standardDir = path.join(app.getPath('appData'), 'afgc-electron');
function resolveDataDir(): string {
  if (process.env.AFGC_DATA_DIR) return process.env.AFGC_DATA_DIR;
  const exeDir = process.env.PORTABLE_EXECUTABLE_DIR || (app.isPackaged ? path.dirname(process.execPath) : '');
  const portable = exeDir ? path.join(exeDir, 'AFGC-Data') : '';
  if (portable && fs.existsSync(portable) && fs.statSync(portable).isDirectory()) {
    const target = path.join(portable, 'afgc.db');
    const source = path.join(standardDir, 'afgc.db');
    if (!fs.existsSync(target) && fs.existsSync(source)) {
      try {
        fs.copyFileSync(source, target);
        fs.chmodSync(target, 0o644);
        if (fs.existsSync(`${source}-wal`)) {
          fs.copyFileSync(`${source}-wal`, `${target}-wal`);
          fs.chmodSync(`${target}-wal`, 0o644);
        }
      } catch {
        /* start with an empty database instead */
      }
    }
    return portable;
  }
  return standardDir;
}
app.setPath('userData', resolveDataDir());

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
const userData = app.getPath('userData');
const dbFile = path.join(userData, 'afgc.db');

initLogger(userData);
log(`AFGC Hub ${app.getVersion()} starting (${isDev ? 'dev' : 'production'})`);

function broadcast(channel: string, payload: unknown) {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(channel, payload);
  }
}

async function openDatabase() {
  fs.mkdirSync(userData, { recursive: true });
  setBackupDir(path.join(userData, 'backups'));
  await db.open(dbFile);
  const report = await migrate((line) => log(`[migrate] ${line}`));
  if (report) log(`Database upgraded v${report.from} → v${report.to} in ${report.durationMs} ms`);
  await adoptEnvToken();
}

/**
 * The old scripts read the start.gg token from a .env file next to the app.
 * If the app has no token yet, take it from there once (stored encrypted).
 */
async function adoptEnvToken() {
  try {
    if (await getSecret('startgg')) return;
    for (const dir of new Set([app.getAppPath(), process.cwd()])) {
      const file = path.join(dir, '.env');
      if (!fs.existsSync(file)) continue;
      const m = /^\s*STARTGG_(?:API_)?TOKEN\s*=\s*["']?([^"'\s#]+)/m.exec(fs.readFileSync(file, 'utf8'));
      if (m) {
        await setSecret('startgg', m[1]);
        log(`Using the start.gg token from ${file}`);
        return;
      }
    }
  } catch (e) {
    log(`Could not read a token from .env: ${(e as Error).message}`);
  }
}

let resolveReady!: () => void;
let rejectReady!: (e: unknown) => void;
const ready = new Promise<void>((res, rej) => {
  resolveReady = res;
  rejectReady = rej;
});

registerIpc({
  ready,
  userDataPath: userData,
  version: app.getVersion(),
  broadcast,
  reopenDatabase: async () => {
    await openDatabase();
  },
});

function createWindow() {
  const icon = path.join(app.getAppPath(), 'resources', 'icons', 'icon.ico');
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: '#13122A',
    autoHideMenuBar: true,
    title: 'AFGC Hub',
    icon: fs.existsSync(icon) ? icon : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Links open in the real browser, never inside the app window.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (e, url) => {
    const allowed = isDev ? url.startsWith(DEV_URL) : url.startsWith('file://');
    if (!allowed) {
      e.preventDefault();
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    }
  });

  if (isDev) {
    void mainWindow.loadURL(DEV_URL);
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    const index = path.join(__dirname, '../renderer/index.html');
    if (!fs.existsSync(index)) {
      dialog.showErrorBox('AFGC Hub', `The app files are missing:\n${index}\n\nRun "npm run build" first.`);
      app.quit();
      return;
    }
    void mainWindow.loadFile(index);
  }
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

/** Startup chores that should not delay the first paint. */
async function afterStartup() {
  try {
    const settings = await getSettings();
    if (settings.autoBackup) {
      const today = new Date().toISOString().slice(0, 10);
      const hasToday = listBackups().some((b) => b.reason === 'daily' && new Date(b.createdAt * 1000).toISOString().slice(0, 10) === today);
      if (!hasToday) await createBackup('daily');
    }
    if (await rankingsService.needsFullRebuild()) {
      log('Rating model changed — rebuilding all rankings in the background');
      await queueRatings('all', 'Build world rankings');
    }
    // Followed organizers: new tournaments once a day (checked every few hours while the app is open).
    await followCheckIfDue();
    setInterval(() => void followCheckIfDue().catch((e) => log(`Organizer check failed: ${(e as Error)?.message || e}`)), 3 * 3600 * 1000);
  } catch (e) {
    log(`Startup chores failed: ${(e as Error).stack || e}`);
  }
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'View',
        submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }],
      },
    ])
  );
  createWindow();
  try {
    await openDatabase();
    resolveReady();
    void afterStartup();
  } catch (err) {
    log(`Startup failed: ${(err as Error).stack || err}`);
    rejectReady(err);
    dialog.showErrorBox(
      'AFGC Hub could not open its database',
      `${(err as Error).message}\n\nYour data has not been changed. Backups are in:\n${path.join(userData, 'backups')}\n\nLog: ${logFile()}`
    );
    app.quit();
  }
});

app.on('window-all-closed', () => app.quit());

// Stop background jobs and close the database cleanly before exiting, so no
// query is left running while the process shuts down.
let shuttingDown = false;
app.on('before-quit', (e) => {
  if (shuttingDown) return;
  e.preventDefault();
  shuttingDown = true;
  void (async () => {
    await jobs.shutdown(5000).catch(() => undefined);
    await db.close().catch(() => undefined);
  })().finally(() => app.quit());
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

process.on('uncaughtException', (e) => log(`Uncaught: ${e.stack || e.message}`));
process.on('unhandledRejection', (r) => log(`Unhandled rejection: ${r instanceof Error ? r.stack : r}`));
