// src/main/db/backup.ts
import fs from 'fs';
import path from 'path';
import { db } from './database';

export interface BackupInfo {
  file: string;
  name: string;
  size: number;
  createdAt: number;
  reason: string;
}

let backupDir = '';
const KEEP_AUTOMATIC = 12;

export function setBackupDir(dir: string) {
  backupDir = dir;
  fs.mkdirSync(dir, { recursive: true });
}

export function getBackupDir() {
  return backupDir;
}

function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function sanitize(reason: string) {
  return reason.replace(/[^a-z0-9-]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 40) || 'manual';
}

/** Writes a consistent, compacted copy of the live database. */
export async function createBackup(reason = 'manual', targetFile?: string): Promise<BackupInfo> {
  if (!backupDir && !targetFile) throw new Error('Backup folder not configured');
  const file = targetFile || path.join(backupDir, `afgc_${stamp()}_${sanitize(reason)}.db`);
  if (fs.existsSync(file)) fs.unlinkSync(file);
  await db.run(`VACUUM INTO ?`, [file]);
  const st = fs.statSync(file);
  if (!targetFile) await pruneAutomatic();
  return { file, name: path.basename(file), size: st.size, createdAt: Math.floor(st.mtimeMs / 1000), reason };
}

export function listBackups(): BackupInfo[] {
  if (!backupDir || !fs.existsSync(backupDir)) return [];
  return fs
    .readdirSync(backupDir)
    .filter((f) => f.endsWith('.db'))
    .map((f) => {
      const full = path.join(backupDir, f);
      const st = fs.statSync(full);
      const m = /^afgc_\d{4}-\d{2}-\d{2}_\d{6}_(.+)\.db$/.exec(f);
      return { file: full, name: f, size: st.size, createdAt: Math.floor(st.mtimeMs / 1000), reason: m ? m[1] : 'imported' };
    })
    .sort((a, b) => b.createdAt - a.createdAt);
}

async function pruneAutomatic() {
  const auto = listBackups().filter((b) => b.reason !== 'manual' && !b.reason.startsWith('before-v'));
  for (const b of auto.slice(KEEP_AUTOMATIC)) {
    try {
      fs.unlinkSync(b.file);
    } catch {
      /* ignore */
    }
  }
}

/** Checks that a file is a SQLite database that looks like an AFGC database. */
export async function validateDatabaseFile(file: string): Promise<{ ok: boolean; message: string }> {
  try {
    const fd = fs.openSync(file, 'r');
    const header = Buffer.alloc(16);
    fs.readSync(fd, header, 0, 16, 0);
    fs.closeSync(fd);
    if (header.toString('latin1') !== 'SQLite format 3\u0000') return { ok: false, message: 'That file is not a SQLite database.' };
  } catch (e) {
    return { ok: false, message: `Could not read the file: ${(e as Error).message}` };
  }
  const sqlite3 = (await import('sqlite3')).default;
  return new Promise((resolve) => {
    const probe = new sqlite3.Database(file, sqlite3.OPEN_READONLY, (err) => {
      if (err) return resolve({ ok: false, message: err.message });
      probe.all(`SELECT name FROM sqlite_master WHERE type='table'`, (e2, rows: any[]) => {
        probe.close();
        if (e2) return resolve({ ok: false, message: e2.message });
        const names = new Set(rows.map((r) => r.name));
        const required = ['tournaments', 'events', 'players'];
        const missing = required.filter((t) => !names.has(t));
        if (missing.length) resolve({ ok: false, message: `Not an AFGC database (missing: ${missing.join(', ')}).` });
        else resolve({ ok: true, message: 'OK' });
      });
    });
  });
}

/**
 * Replaces the live database with another file. Takes a safety backup first,
 * closes the connection, swaps files (removing stale WAL/SHM), and reopens.
 */
export async function restoreDatabase(sourceFile: string, reopen: () => Promise<void>): Promise<BackupInfo> {
  const check = await validateDatabaseFile(sourceFile);
  if (!check.ok) throw new Error(check.message);
  const safety = await createBackup('before-restore');
  const live = db.path;
  const staged = `${live}.restore-tmp`;
  fs.copyFileSync(sourceFile, staged);
  await db.close();
  for (const ext of ['-wal', '-shm']) {
    try {
      fs.unlinkSync(live + ext);
    } catch {
      /* not present */
    }
  }
  fs.renameSync(staged, live);
  await reopen();
  return safety;
}
