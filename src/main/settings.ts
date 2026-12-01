// src/main/settings.ts
//
// App settings live in the database's `config` table, so they travel with
// backups. API tokens are encrypted with the OS keychain (DPAPI on Windows)
// through Electron's safeStorage when it is available.
import { db } from './db/database';
import type { AppSettings } from '../shared/api';

type SafeStorage = {
  isEncryptionAvailable(): boolean;
  encryptString(s: string): Buffer;
  decryptString(b: Buffer): string;
};

function safeStorage(): SafeStorage | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const electron = require('electron');
    const ss = electron?.safeStorage as SafeStorage | undefined;
    return ss && typeof ss.isEncryptionAvailable === 'function' && ss.isEncryptionAvailable() ? ss : null;
  } catch {
    return null;
  }
}

const DEFAULTS: Omit<AppSettings, 'startggTokenSet' | 'startggTokenPreview' | 'liquipediaTokenSet' | 'liquipediaTokenPreview'> = {
  discoverMinEntrants: 8,
  discoverIncludeOnline: true,
  autoRecompute: true,
  autoFinalize: true,
  autoBackup: true,
  rankingActiveDays: 365,
  rankingMinSets: 10,
  lastRankingGameId: null,
  flagsFolder: '',
};

async function getRaw(key: string): Promise<string | null> {
  const row = await db.get<{ value: string }>(`SELECT value FROM config WHERE key = ?`, [key]);
  return row ? row.value : null;
}

async function setRaw(key: string, value: string | null) {
  if (value === null) await db.run(`DELETE FROM config WHERE key = ?`, [key]);
  else await db.run(`INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)`, [key, value]);
}

export async function getSecret(name: 'startgg' | 'liquipedia' | 'challonge'): Promise<string | null> {
  const raw = await getRaw(`secret.${name}`);
  if (!raw) return null;
  if (raw.startsWith('enc:')) {
    const ss = safeStorage();
    if (!ss) return null;
    try {
      return ss.decryptString(Buffer.from(raw.slice(4), 'base64'));
    } catch {
      return null;
    }
  }
  return raw.startsWith('plain:') ? raw.slice(6) : raw;
}

export async function setSecret(name: 'startgg' | 'liquipedia' | 'challonge', value: string | null) {
  const v = value?.trim() || null;
  if (!v) return setRaw(`secret.${name}`, null);
  const ss = safeStorage();
  await setRaw(`secret.${name}`, ss ? `enc:${ss.encryptString(v).toString('base64')}` : `plain:${v}`);
}

function preview(token: string | null) {
  if (!token) return '';
  return token.length <= 8 ? '••••' : `${token.slice(0, 4)}••••${token.slice(-4)}`;
}

export async function getSettings(): Promise<AppSettings> {
  const out: any = { ...DEFAULTS };
  const rows = await db.all<{ key: string; value: string }>(`SELECT key, value FROM config WHERE key LIKE 'setting.%'`);
  for (const r of rows) {
    const k = r.key.slice('setting.'.length);
    if (!(k in DEFAULTS)) continue;
    try {
      out[k] = JSON.parse(r.value);
    } catch {
      /* ignore malformed */
    }
  }
  const sg = await getSecret('startgg');
  const lp = await getSecret('liquipedia');
  out.startggTokenSet = !!sg;
  out.startggTokenPreview = preview(sg);
  out.liquipediaTokenSet = !!lp;
  out.liquipediaTokenPreview = preview(lp);
  return out as AppSettings;
}

export async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in DEFAULTS)) continue; // tokens go through setSecret
    await setRaw(`setting.${k}`, JSON.stringify(v));
  }
  return getSettings();
}
