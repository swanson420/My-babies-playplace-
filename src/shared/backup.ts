import type { D1Database, D1PreparedStatement } from './db.js';

/** One row as it sits in the database. */
export type BackupRow = Record<string, string | number | null>;

export interface BackupPage {
  rows: BackupRow[];
  /** Pass this back as `after` to get the next page. Null on the last page. */
  next: number | null;
}

/** How the Backup module saves and puts back one table. */
export interface BackupPart {
  name: string;
  /** True when the parent shouldn't be able to read it in the backup file. Backup seals it. */
  isPrivate: boolean;
  read(env: { DB: D1Database }, after: number, limit?: number): Promise<BackupPage>;
  /** Putting the same rows back twice is safe. */
  planRestore(env: { DB: D1Database }, rows: BackupRow[]): D1PreparedStatement[];
}

/**
 * Makes the backup part for a table. `keys` is its primary key and `others` is every other
 * column, so a new column must be added here too.
 */
export function tableBackup(
  table: string,
  keys: string[],
  others: string[],
  options: { isPrivate?: boolean } = {}
): BackupPart {
  const columns = [...keys, ...others];
  const update = others.map((c) => `${c} = excluded.${c}`).join(', ');
  const insert =
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')}) ` +
    `ON CONFLICT (${keys.join(', ')}) DO ${update ? `UPDATE SET ${update}` : 'NOTHING'}`;

  return {
    name: table,
    isPrivate: options.isPrivate ?? false,
    async read(env, after, limit = 100) {
      const { results } = await env.DB.prepare(
        `SELECT rowid AS backup_row, ${columns.join(', ')} FROM ${table} WHERE rowid > ? ORDER BY rowid LIMIT ?`
      )
        .bind(after, limit)
        .all<BackupRow & { backup_row: number }>();
      return {
        rows: results.map(({ backup_row, ...row }) => row as BackupRow),
        next: results.length === limit ? results[results.length - 1].backup_row : null,
      };
    },
    planRestore: (env, rows) =>
      rows.map((row) => env.DB.prepare(insert).bind(...columns.map((c) => row[c] ?? null))),
  };
}
