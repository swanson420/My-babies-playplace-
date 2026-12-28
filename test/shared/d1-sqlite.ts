import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { D1Database, D1PreparedStatement, D1Result } from '../../src/shared/db.js';

/**
 * A stand-in for Cloudflare's D1 that runs on a phone. d1-sqlite.test.ts holds it to
 * answers recorded from the real thing. Where it can't copy D1, it throws.
 */

type Bound = string | number | null | Uint8Array;

const MAX_PARAMS = 100; // D1's own limit

/** Text, names, and comments are skipped so a "?" or ";" inside them doesn't count. */
const TOKENS = /'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|\/\*[\s\S]*?\*\/|\?\d*|[:@$][A-Za-z_]\w*|;/g;

function countParams(sql: string): number {
  let highest = 0;
  for (const [token] of sql.matchAll(TOKENS)) {
    if (/^[:@$]/.test(token)) throw new Error(`Test database: use ? instead of ${token}`);
    if (token[0] === '?') highest = Math.max(highest, token === '?' ? highest + 1 : Number(token.slice(1)));
  }
  return highest;
}

function checkOneStatement(sql: string): void {
  if (/^\s*(BEGIN|COMMIT|END|ROLLBACK|SAVEPOINT|RELEASE)\b/i.test(sql)) {
    throw new Error('D1_ERROR: D1 does not allow transaction statements. Use batch().');
  }
  if (/^\s*CREATE\s+(TEMP\w*\s+)?TRIGGER\b/i.test(sql)) return;
  const bare = sql.replace(TOKENS, (token) => (token === ';' ? ';' : token.startsWith('-') || token.startsWith('/') ? ' ' : 'x'));
  if (/;\s*\S/.test(bare)) throw new Error('Test database: prepare one statement at a time.');
}

function toBound(value: unknown): Bound {
  if (value === null || typeof value === 'string' || typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  throw new Error(`D1_TYPE_ERROR: Type '${typeof value}' not supported for value '${String(value)}'`);
}

function fromStored(value: unknown): unknown {
  if (typeof value === 'bigint') return Number(value);
  return value instanceof Uint8Array ? [...value] : value;
}

function asD1Error(err: unknown): Error {
  const { message, errcode } = err as Error & { errcode?: number };
  if (errcode === undefined || message.startsWith('D1_')) return err as Error;
  return new Error(`D1_ERROR: ${message}: ${(errcode & 0xff) === 19 ? 'SQLITE_CONSTRAINT' : 'SQLITE_ERROR'}`);
}

class SqliteStatement implements D1PreparedStatement {
  constructor(
    private readonly db: DatabaseSync,
    private readonly sql: string,
    private readonly params: Bound[] = []
  ) {}

  bind(...values: unknown[]): D1PreparedStatement {
    return new SqliteStatement(this.db, this.sql, values.map(toBound));
  }

  /** Not async on purpose: nothing else can slip in halfway through a batch. */
  execute<T>(): D1Result<T> {
    try {
      checkOneStatement(this.sql);
      const statement = this.db.prepare(this.sql);
      if (countParams(this.sql) !== this.params.length) {
        throw new Error('D1_ERROR: Wrong number of parameter bindings for SQL query.');
      }
      if (this.params.length > MAX_PARAMS) throw new Error('D1_ERROR: too many SQL variables: SQLITE_ERROR');
      statement.setReadBigInts(true);
      const before = this.count('total_changes');
      const rows = statement.all(...this.params) as Record<string, unknown>[];
      return {
        results: rows.map((row) =>
          Object.fromEntries(Object.entries(row).map(([key, value]) => [key, fromStored(value)]))
        ) as T[],
        success: true,
        // Like D1, this includes rows removed by ON DELETE CASCADE.
        meta: { changes: this.count('total_changes') - before, last_row_id: this.count('last_insert_rowid') },
      };
    } catch (err) {
      throw asD1Error(err);
    }
  }

  private count(name: 'total_changes' | 'last_insert_rowid'): number {
    return (this.db.prepare(`SELECT ${name}() AS n`).get() as { n: number }).n;
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const row = this.execute<Record<string, unknown>>().results[0];
    if (!row) return null;
    if (colName === undefined) return row as T;
    if (!Object.hasOwn(row, colName)) throw new Error(`D1_COLUMN_NOTFOUND: Column not found (${colName})`);
    return row[colName] as T;
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    return this.execute<T>();
  }

  async run(): Promise<D1Result> {
    return this.execute();
  }
}

/** An empty database. Most tests want createTestDb() instead. */
export function createSqliteD1(db = new DatabaseSync(':memory:')): D1Database {
  db.exec('PRAGMA foreign_keys = ON;');
  return {
    prepare: (query) => new SqliteStatement(db, query),
    async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      if (statements.length === 0) throw new Error('D1_ERROR: No SQL statements detected.');
      db.exec('BEGIN IMMEDIATE');
      try {
        const results = statements.map((statement) => (statement as SqliteStatement).execute<T>());
        db.exec('COMMIT');
        return results;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    /** Like D1, every line has to be a whole statement. */
    async exec(query) {
      const lines = query.trim().split('\n');
      lines.forEach((line, i) => {
        try {
          db.exec(line);
        } catch (err) {
          throw new Error(`D1_EXEC_ERROR: Error in line ${i + 1}: ${line}: ${(err as Error).message}: SQLITE_ERROR`);
        }
      });
      return { count: lines.length, duration: 0 };
    },
  };
}

/** A fresh database with every module's migrations applied, in order. */
export async function createTestDb(): Promise<D1Database> {
  const db = new DatabaseSync(':memory:');
  const d1 = createSqliteD1(db);
  for (const file of readdirSync('migrations').filter((f) => f.endsWith('.sql')).sort()) {
    db.exec(readFileSync(`migrations/${file}`, 'utf8'));
  }
  return d1;
}
