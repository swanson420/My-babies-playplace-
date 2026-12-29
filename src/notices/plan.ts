import type { D1Database, D1PreparedStatement } from '../shared/db.js';
import type { Feature } from '../switches/index.js';

export type NoticeKind =
  | 'chat'
  | 'turn'
  | 'game_over'
  | 'board'
  | 'note'
  | 'broken'
  | 'fixed';

export interface NoticesDbEnv {
  DB: D1Database;
}

export interface PlanNoticeInput {
  to: readonly string[];
  kind: NoticeKind;
  feature: Feature | null;
  key: string;
}

export interface StatementPlan {
  statements: D1PreparedStatement[];
}

function normalizeKey(key: string): string | null {
  if (typeof key !== 'string') return null;
  const trimmed = key.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Lights a dot for each recipient in `to`.
 * Same (account_id, key) keeps one row and updates its kind, feature, and timestamp.
 * Empty `to` or empty/whitespace `key` yields zero statements.
 */
export function planNotice(env: NoticesDbEnv, input: PlanNoticeInput): StatementPlan {
  const key = normalizeKey(input.key);
  if (!key) {
    return { statements: [] };
  }

  const uniqueRecipients = Array.from(new Set(input.to.filter(Boolean)));
  if (uniqueRecipients.length === 0) {
    return { statements: [] };
  }

  const now = Date.now();
  const sql = `
    INSERT INTO notices (account_id, key, kind, feature, created_at)
    VALUES (?1, ?2, ?3, ?4, ?5)
    ON CONFLICT (account_id, key) DO UPDATE SET
      kind = excluded.kind,
      feature = excluded.feature,
      created_at = excluded.created_at
  `;

  const statements = uniqueRecipients.map((accountId) =>
    env.DB.prepare(sql).bind(accountId, key, input.kind, input.feature, now)
  );

  return { statements };
}

/**
 * Puts out one person's dot for `key`.
 * Empty/whitespace `key` yields zero statements.
 */
export function planReadNotice(
  env: NoticesDbEnv,
  accountId: string,
  key: string
): StatementPlan {
  const normalizedKey = normalizeKey(key);
  if (!normalizedKey) {
    return { statements: [] };
  }

  const statement = env.DB.prepare(
    `DELETE FROM notices WHERE account_id = ?1 AND key = ?2`
  ).bind(accountId, normalizedKey);

  return { statements: [statement] };
}

/**
 * Puts out the dot for `key` for everyone.
 * Empty/whitespace `key` yields zero statements.
 */
export function planForgetNotice(env: NoticesDbEnv, key: string): StatementPlan {
  const normalizedKey = normalizeKey(key);
  if (!normalizedKey) {
    return { statements: [] };
  }

  const statement = env.DB.prepare(`DELETE FROM notices WHERE key = ?1`).bind(normalizedKey);

  return { statements: [statement] };
}
