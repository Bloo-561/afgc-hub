// src/main/services/flags.ts
//
// Country flags for Top 8 graphics and posts:
//  - a PNG file per country (the app ships a copy in resources/flags; the
//    "Flags folder" setting points graphics exports at your own folder),
//  - an emoji flag for the text you post.
import fs from 'fs';
import path from 'path';
import { findCountry } from './countries';

/** Countries whose flag file is named differently from the country's name. */
const FILE_BY_CODE: Record<string, string> = {
  AX: 'Aland',
  BQ: 'Netherlands-Antilles',
  SX: 'Netherlands-Antilles',
  CD: 'Democratic-Republic-of-the-Congo',
  CG: 'Republic-of-the-Congo',
  CI: 'Cote-dIvoire',
  FO: 'Faroes',
  GF: 'France',
  GP: 'France',
  RE: 'France',
  PM: 'France',
  MK: 'Macedonia',
  SZ: 'Swaziland',
  TL: 'East-Timor',
  UM: 'United-States',
  VI: 'US-Virgin-Islands',
  WF: 'Wallis-And-Futuna',
};

/** Parts of the UK that have their own flag (file and emoji). */
const NATIONS: Record<string, { file: string; emoji: string }> = {
  england: { file: 'England', emoji: '\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}' },
  scotland: { file: 'Scotland', emoji: '\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}' },
  wales: { file: 'Wales', emoji: '\u{1F3F4}\u{E0067}\u{E0062}\u{E0077}\u{E006C}\u{E0073}\u{E007F}' },
};

const fileSafe = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’']/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export interface FlagInfo {
  country: string;
  code: string | null;
  /** File name in the flags folder, e.g. "Israel.png" ("Unknown.png" when not found). */
  file: string;
  /** Full path in your flags folder (or the app's copy) when the file exists. */
  path: string | null;
  emoji: string;
}

export function flagEmoji(country: string | null | undefined): string {
  const raw = (country || '').trim().toLowerCase();
  if (NATIONS[raw]) return NATIONS[raw].emoji;
  const code = findCountry(country)?.code;
  if (!code) return '';
  return String.fromCodePoint(...[...code].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
}

export function flagFileName(country: string | null | undefined): string {
  const raw = (country || '').trim().toLowerCase();
  if (NATIONS[raw]) return `${NATIONS[raw].file}.png`;
  const info = findCountry(country);
  if (!info) return 'Unknown.png';
  return `${FILE_BY_CODE[info.code] || fileSafe(info.name)}.png`;
}

/** Looks up flags, preferring the user's folder and falling back to the app's copy. */
export function lookupFlags(countries: string[], folders: string[]): FlagInfo[] {
  const usable = folders.filter((f) => f && fs.existsSync(f));
  return countries.map((country) => {
    let file = flagFileName(country);
    let found = usable.map((f) => path.join(f, file)).find((p) => fs.existsSync(p)) || null;
    if (!found) {
      file = 'Unknown.png';
      found = usable.map((f) => path.join(f, file)).find((p) => fs.existsSync(p)) || null;
    }
    return { country, code: findCountry(country)?.code ?? null, file, path: found, emoji: flagEmoji(country) };
  });
}

/** Reads a flag as a data: URL for showing it in the window. */
export function flagDataUrl(file: string | null): string | null {
  if (!file) return null;
  try {
    return `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
  } catch {
    return null;
  }
}
