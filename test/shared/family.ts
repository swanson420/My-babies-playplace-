import { STARTING_COINS } from '../../src/coins/settings.js';
import worker from '../../src/worker.js';
import type { SiteEnv } from '../../src/worker.js';
import { createTestEnv } from './site.js';

export type Reply = Record<string, any> & { status: number };

/** A site with one parent and three kids, all logged in. Start most tests with this. */
export async function createFamily() {
  const env: SiteEnv = await createTestEnv();
  const tokens: Record<string, string> = {};

  /** `who` is 'admin', 'kid1', 'kid2', 'kid3', or null for nobody. */
  const fetchAs = (who: string | null, route: string, body?: BodyInit, headers: Record<string, string> = {}) => {
    const [method, path] = route.split(' ');
    const login: Record<string, string> = who ? { authorization: `Bearer ${tokens[who]}` } : {};
    return worker.fetch(new Request(`https://x${path}`, { method, body, headers: { ...login, ...headers } }), env);
  };

  /** Sends JSON and reads JSON: `await send('kid1', 'POST /chat/messages', { text: 'hi' })` */
  const send = async (who: string | null, route: string, body?: unknown): Promise<Reply> => {
    const res = await fetchAs(who, route, body === undefined ? undefined : JSON.stringify(body));
    return { ...((await res.json()) as object), status: res.status };
  };

  const pins = { admin: '1234', kid1: '1111', kid2: '2222', kid3: '3333' };
  await send(null, 'POST /accounts/setup', {
    setupCode: 'one',
    people: Object.entries(pins).map(([id, pin]) => ({
      id, pin, role: id === 'admin' ? 'admin' : 'kid', displayName: id, avatar: 'fox', color: 'blue',
    })),
  });
  for (const [accountId, pin] of Object.entries(pins)) {
    tokens[accountId] = (await send(null, 'POST /accounts/login', { accountId, pin, deviceId: accountId })).token;
  }
  return { env, send, fetchAs };
}

/** Spends an account down to exactly `coins`, for tests about not having enough. */
export async function leaveCoins(env: SiteEnv, accountId: string, coins: number): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO coin_ledger (id, account_id, amount, source, day_key, created_at)
     VALUES (?, ?, ?, 'buy:test-spend', '2000-01-01', 0)`
  )
    .bind(`spend-${accountId}`, accountId, coins - STARTING_COINS)
    .run();
}
