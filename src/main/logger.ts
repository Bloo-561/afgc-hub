// src/main/logger.ts
import fs from 'fs';
import path from 'path';

let file = '';

export function initLogger(dir: string) {
  file = path.join(dir, 'afgc.log');
  try {
    // Keep the log from growing forever.
    if (fs.existsSync(file) && fs.statSync(file).size > 5 * 1024 * 1024) {
      fs.renameSync(file, path.join(dir, 'afgc.old.log'));
    }
  } catch {
    /* ignore */
  }
}

export function logFile() {
  return file;
}

export function log(message: string) {
  const line = `[${new Date().toISOString()}] ${message}\n`;
  if (file) {
    try {
      fs.appendFileSync(file, line);
    } catch {
      /* ignore */
    }
  }
  // eslint-disable-next-line no-console
  console.log(line.trimEnd());
}
