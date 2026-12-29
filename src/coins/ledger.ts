import type { D1Database, D1PreparedStatement } from '../shared/db.js';
import { AppError } from '../shared/http.js';
import { GAME_COINS_PER_DAY, MAX_COINS_PER_DAY, STARTING_COINS, getDayKey } from './settings.js';
import type { TimeZoneEnv } from './settings.js';

export interface LedgerEnv extends TimeZoneEnv {
  DB: D1Database;
}

export interface CreditInput {
  accountId: string;
  amount: number;
  source: string;
}

export interface CreditPlan {
  statements: D1PreparedStatement[];
}

function normalizeAccountId(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new AppError(400, 'INVALID_ID', 'Account id is required.');
  }
  const id = raw.trim();
  if (!id) {
    throw new AppError(400, 'INVALID_ID', 'Account id is required.');
  }
  return id;
}

function normalizeSource(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new AppError(400, 'INVALID_SOURCE', 'Payment source is required.');
  }
  const source = raw.trim();
  if (!source) {
    throw new AppError(400, 'INVALID_SOURCE', 'Payment source is required.');
  }
  if (source.startsWith('buy:')) {
    throw new AppError(400, 'INVALID_SOURCE', 'That payment source is reserved for shop purchases.');
  }
  return source;
}

/**
 * Prepares statements to credit coins to an account inside a caller's DB.batch().
 * - Trimmed (accountId, source) never pays twice (UNIQUE constraint + INSERT OR IGNORE).
 * - Enforces MAX_COINS_PER_DAY overall, and GAME_COINS_PER_DAY for `game:` sources.
 * - Inserts nothing when the daily limit is already reached.
 */
export function planCredit(env: LedgerEnv, input: CreditInput): CreditPlan {
  const accountId = normalizeAccountId(input.accountId);
  const source = normalizeSource(input.source);
  const { amount } = input;

  if (!Number.isInteger(amount) || amount < 0) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Coin amount must be a whole number.');
  }
  if (amount === 0) {
    return { statements: [] };
  }

  const dailyCap = source.startsWith('game:')
    ? Math.min(MAX_COINS_PER_DAY, GAME_COINS_PER_DAY)
    : MAX_COINS_PER_DAY;
  const now = Date.now();
  const dayKey = getDayKey(now, env);
  const ledgerId = crypto.randomUUID();

  const stmt = env.DB.prepare(
    `INSERT OR IGNORE INTO coin_ledger (id, account_id, amount, source, day_key, created_at)
     SELECT ?, ?, MIN(?, ? - COALESCE((
       SELECT SUM(amount) FROM coin_ledger
       WHERE account_id = ? AND amount > 0 AND day_key = ?
     ), 0)), ?, ?, ?
     WHERE (? - COALESCE((
       SELECT SUM(amount) FROM coin_ledger
       WHERE account_id = ? AND amount > 0 AND day_key = ?
     ), 0)) > 0`
  ).bind(
    ledgerId,
    accountId,
    amount,
    dailyCap,
    accountId,
    dayKey,
    source,
    dayKey,
    now,
    dailyCap,
    accountId,
    dayKey
  );

  return { statements: [stmt] };
}

/** Returns what was really paid for (accountId, source). Call after the batch. */
export async function getEarned(env: LedgerEnv, accountId: string, source: string): Promise<number> {
  const row = await env.DB.prepare(
    'SELECT amount FROM coin_ledger WHERE account_id = ? AND source = ? AND amount > 0'
  )
    .bind(accountId.trim(), source.trim())
    .first<{ amount: number }>();
  return row?.amount ?? 0;
}

/** Current balance, derived from STARTING_COINS plus the full coin_ledger sum. */
export async function getBalance(env: LedgerEnv, accountId: string): Promise<number> {
  const row = await env.DB.prepare(
    'SELECT COALESCE(SUM(amount), 0) AS total FROM coin_ledger WHERE account_id = ?'
  )
    .bind(accountId.trim())
    .first<{ total: number }>();
  return STARTING_COINS + (row?.total ?? 0);
}

/** Total positive coins earned today in the family's time zone. */
export async function getEarnedToday(
  env: LedgerEnv,
  accountId: string,
  nowMs = Date.now()
): Promise<number> {
  const dayKey = getDayKey(nowMs, env);
  const row = await env.DB.prepare(
    `SELECT COALESCE(SUM(amount), 0) AS total
     FROM coin_ledger
     WHERE account_id = ? AND amount > 0 AND day_key = ?`
  )
    .bind(accountId.trim(), dayKey)
    .first<{ total: number }>();
  return row?.total ?? 0;
}
