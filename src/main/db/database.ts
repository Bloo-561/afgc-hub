// src/main/db/database.ts
//
// Thin promise wrapper around a single sqlite3 connection.
//
// Why this exists: sqlite3 shares one connection between every caller, so a
// naive "BEGIN … COMMIT" lets unrelated queries (a page refresh, a second
// import) slip into the middle of someone else's transaction. Here every
// transaction holds a lock, and code running *inside* the transaction is
// recognised through AsyncLocalStorage so it never waits on its own lock.
import sqlite3 from 'sqlite3';
import { AsyncLocalStorage } from 'async_hooks';

export type SqlParam = string | number | null | undefined | Buffer | boolean;

export interface RunResult {
  lastID: number;
  changes: number;
}

const txContext = new AsyncLocalStorage<{ depth: number }>();

class Mutex {
  private queue: Array<() => void> = [];
  private locked = false;

  async acquire(): Promise<() => void> {
    if (!this.locked) {
      this.locked = true;
      return () => this.release();
    }
    return new Promise((resolve) => {
      this.queue.push(() => resolve(() => this.release()));
    });
  }

  private release() {
    const next = this.queue.shift();
    if (next) next();
    else this.locked = false;
  }

  get isLocked() {
    return this.locked;
  }
}

function normalize(params: SqlParam[] = []): any[] {
  return params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));
}

export class Database {
  private db: sqlite3.Database | null = null;
  private lock = new Mutex();
  public path = '';

  async open(file: string): Promise<void> {
    this.path = file;
    this.db = await new Promise<sqlite3.Database>((resolve, reject) => {
      const conn = new sqlite3.Database(file, (err) => (err ? reject(err) : resolve(conn)));
    });
    this.db.configure('busyTimeout', 30000);
    // Execute statements strictly in the order they are issued.
    this.db.serialize();
    await this.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;
      PRAGMA temp_store = MEMORY;
      PRAGMA cache_size = -32000;
    `);
  }

  get isOpen() {
    return !!this.db;
  }

  async close(): Promise<void> {
    if (!this.db) return;
    const release = await this.lock.acquire();
    try {
      // Fold the WAL back into the main file so the .db is self-contained.
      await this.rawExec('PRAGMA wal_checkpoint(TRUNCATE);').catch(() => undefined);
      await new Promise<void>((resolve, reject) => this.db!.close((err) => (err ? reject(err) : resolve())));
      this.db = null;
    } finally {
      release();
    }
  }

  private conn(): sqlite3.Database {
    if (!this.db) throw new Error('Database is not open');
    return this.db;
  }

  /** Waits for any running transaction unless we are inside it. */
  private async gate<T>(fn: () => Promise<T>): Promise<T> {
    if (txContext.getStore() || !this.lock.isLocked) return fn();
    const release = await this.lock.acquire();
    release();
    return fn();
  }

  private rawExec(sql: string): Promise<void> {
    return new Promise((resolve, reject) => this.conn().exec(sql, (err) => (err ? reject(err) : resolve())));
  }

  exec(sql: string): Promise<void> {
    return this.gate(() => this.rawExec(sql));
  }

  all<T = any>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    return this.gate(
      () =>
        new Promise<T[]>((resolve, reject) =>
          this.conn().all(sql, normalize(params), (err, rows) => (err ? reject(err) : resolve((rows || []) as T[])))
        )
    );
  }

  get<T = any>(sql: string, params: SqlParam[] = []): Promise<T | null> {
    return this.gate(
      () =>
        new Promise<T | null>((resolve, reject) =>
          this.conn().get(sql, normalize(params), (err, row) => (err ? reject(err) : resolve((row as T) ?? null)))
        )
    );
  }

  run(sql: string, params: SqlParam[] = []): Promise<RunResult> {
    return this.gate(
      () =>
        new Promise<RunResult>((resolve, reject) =>
          this.conn().run(sql, normalize(params), function (err) {
            if (err) reject(err);
            else resolve({ lastID: this.lastID, changes: this.changes });
          })
        )
    );
  }

  /**
   * Runs one statement for many parameter rows using a prepared statement.
   * Outside a transaction it opens its own, so the rows land all-or-nothing
   * and no other caller's transaction can swallow half of them.
   */
  async batch(sql: string, rows: SqlParam[][]): Promise<number> {
    if (rows.length === 0) return 0;
    if (!txContext.getStore()) return this.tx(() => this.batch(sql, rows));
    return this.gate(async () => {
      const stmt = this.conn().prepare(sql);
      let changes = 0;
      try {
        for (const row of rows) {
          changes += await new Promise<number>((resolve, reject) =>
            stmt.run(normalize(row), function (err) {
              if (err) reject(err);
              else resolve(this.changes);
            })
          );
        }
      } finally {
        await new Promise<void>((resolve) => stmt.finalize(() => resolve()));
      }
      return changes;
    });
  }

  /**
   * Fast bulk insert: packs many rows into each INSERT statement.
   * `verb` can be 'INSERT', 'INSERT OR REPLACE' or 'INSERT OR IGNORE'.
   */
  async insertMany(table: string, cols: string[], rows: SqlParam[][], verb = 'INSERT', suffix = ''): Promise<number> {
    if (rows.length === 0) return 0;
    if (!txContext.getStore()) return this.tx(() => this.insertMany(table, cols, rows, verb, suffix));
    const perRow = cols.length;
    const chunk = Math.max(1, Math.min(500, Math.floor(30000 / perRow)));
    const rowSql = `(${cols.map(() => '?').join(',')})`;
    let changes = 0;
    for (let i = 0; i < rows.length; i += chunk) {
      const slice = rows.slice(i, i + chunk);
      const sql = `${verb} INTO ${table} (${cols.join(',')}) VALUES ${slice.map(() => rowSql).join(',')} ${suffix}`;
      const res = await this.run(sql, slice.flat());
      changes += res.changes;
    }
    return changes;
  }

  /**
   * Runs fn inside BEGIN IMMEDIATE … COMMIT. Nested calls join the outer
   * transaction. Everything else waits until the transaction finishes.
   */
  async tx<T>(fn: () => Promise<T>): Promise<T> {
    const ctx = txContext.getStore();
    if (ctx) {
      ctx.depth++;
      try {
        return await fn();
      } finally {
        ctx.depth--;
      }
    }
    const release = await this.lock.acquire();
    try {
      return await txContext.run({ depth: 1 }, async () => {
        await this.rawExec('BEGIN IMMEDIATE');
        try {
          const result = await fn();
          await this.rawExec('COMMIT');
          return result;
        } catch (err) {
          await this.rawExec('ROLLBACK').catch(() => undefined);
          throw err;
        }
      });
    } finally {
      release();
    }
  }

  /** Run with foreign keys temporarily off (needed for key-rewriting migrations). */
  async withoutForeignKeys<T>(fn: () => Promise<T>): Promise<T> {
    await this.exec('PRAGMA foreign_keys = OFF');
    try {
      return await fn();
    } finally {
      await this.exec('PRAGMA foreign_keys = ON');
    }
  }
}

export const db = new Database();
