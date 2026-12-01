// src/main/services/base.service.ts
//
// Small base class kept for the circuit, Top 8 and Liquipedia services.
// Everything goes through the shared, transaction-safe database wrapper.
import { db, SqlParam } from '../db/database';

export abstract class BaseService {
  protected async query<T = any>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    return db.all<T>(sql, params);
  }

  protected async queryOne<T = any>(sql: string, params: SqlParam[] = []): Promise<T | null> {
    return db.get<T>(sql, params);
  }

  protected async run(sql: string, params: SqlParam[] = []): Promise<{ lastID: number; changes: number }> {
    return db.run(sql, params);
  }

  protected async transaction<T>(fn: () => Promise<T>): Promise<T> {
    return db.tx(fn);
  }
}
