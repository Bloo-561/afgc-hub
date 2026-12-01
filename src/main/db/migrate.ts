// src/main/db/migrate.ts
import { db } from './database';
import { MIGRATIONS, LATEST_VERSION } from './schema';
import { createBackup } from './backup';

export interface MigrationReport {
  from: number;
  to: number;
  ranAt: number;
  backupFile: string | null;
  lines: string[];
  durationMs: number;
}

export async function getUserVersion(): Promise<number> {
  const row = await db.get<{ user_version: number }>('PRAGMA user_version');
  return row?.user_version ?? 0;
}

async function isFreshDatabase(): Promise<boolean> {
  const row = await db.get<{ n: number }>(`SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name='tournaments'`);
  return !row || row.n === 0;
}

/**
 * Brings the database up to LATEST_VERSION. Returns a report when anything
 * ran (so the UI can show what changed), or null when already current.
 */
export async function migrate(log: (line: string) => void = () => undefined): Promise<MigrationReport | null> {
  const from = await getUserVersion();
  if (from >= LATEST_VERSION) return null;
  const started = Date.now();
  const lines: string[] = [];
  const record = (line: string) => {
    lines.push(line);
    log(line);
  };

  let backupFile: string | null = null;
  if (!(await isFreshDatabase())) {
    const backup = await createBackup(`before-v${LATEST_VERSION}-upgrade`);
    backupFile = backup.file;
    record(`Backed up your database before upgrading: ${backup.name}`);
  }

  for (const m of MIGRATIONS) {
    if (m.version <= from) continue;
    const t0 = Date.now();
    await m.up({ db, log: record });
    await db.exec(`PRAGMA user_version = ${m.version}`);
    log(`  ✓ migration ${m.version} "${m.name}" (${Date.now() - t0} ms)`);
  }

  if (backupFile) {
    // Reclaim the space freed by removed rows and tables.
    const t0 = Date.now();
    await db.exec('VACUUM');
    log(`  ✓ compacted database (${Date.now() - t0} ms)`);
  }

  const report: MigrationReport = { from, to: LATEST_VERSION, ranAt: Math.floor(Date.now() / 1000), backupFile, lines, durationMs: Date.now() - started };
  await db.run(`INSERT OR REPLACE INTO config (key, value) VALUES ('migration.lastReport', ?)`, [JSON.stringify(report)]);
  return report;
}
