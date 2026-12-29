import { listPeople, requireAdmin, requireUser, type AccountsEnv } from '../accounts/index.js';
import { AppError, json, readJson, safeDecode, serve } from '../shared/http.js';
import { switchesBackup } from './backup.js';

export type SwitchesEnv = AccountsEnv;

export const FEATURES = [
  'chat',
  'board',
  'games',
  'arcade',
  'music',
  'drawings',
  'rooms',
  'journals',
] as const;

export type Feature = (typeof FEATURES)[number];
export type FeatureMap = Record<Feature, boolean>;

export { switchesBackup };

/** How each feature is said to a kid. */
const SPOKEN: Record<Feature, string> = {
  chat: 'Chat is',
  board: 'The family board is',
  games: 'Family games are',
  arcade: 'The arcade is',
  music: 'Music is',
  drawings: 'Drawing is',
  rooms: 'Rooms are',
  journals: 'Journals are',
};

function isFeature(value: string): value is Feature {
  return (FEATURES as readonly string[]).includes(value);
}

function allOn(): FeatureMap {
  return {
    chat: true,
    board: true,
    games: true,
    arcade: true,
    music: true,
    drawings: true,
    rooms: true,
    journals: true,
  };
}

async function readAccountFeatures(env: SwitchesEnv, accountId: string): Promise<FeatureMap> {
  const map = allOn();
  const rows = await env.DB.prepare(
    'SELECT feature, is_on FROM feature_switches WHERE account_id = ?'
  )
    .bind(accountId)
    .all<{ feature: string; is_on: number }>();

  for (const row of rows.results) {
    if (isFeature(row.feature)) {
      map[row.feature] = row.is_on === 1;
    }
  }
  return map;
}

export async function listFeatures(env: SwitchesEnv, accountId: string): Promise<FeatureMap> {
  const people = await listPeople(env);
  const target = people.find((p) => p.id === accountId);
  if (target?.role === 'admin') {
    return allOn();
  }

  return readAccountFeatures(env, accountId);
}

export async function requireFeature(request: Request, env: SwitchesEnv, feature: Feature) {
  const who = await requireUser(request, env);
  if (who.role === 'admin') {
    return who;
  }

  const row = await env.DB.prepare(
    'SELECT is_on FROM feature_switches WHERE account_id = ? AND feature = ?'
  )
    .bind(who.id, feature)
    .first<{ is_on: number }>();

  if (row && row.is_on === 0) {
    throw new AppError(403, 'FEATURE_OFF', `${SPOKEN[feature]} turned off right now.`);
  }
  return who;
}

export async function whoHasFeature(env: SwitchesEnv, feature: Feature): Promise<string[]> {
  const people = await listPeople(env);
  const offRows = await env.DB.prepare(
    'SELECT account_id FROM feature_switches WHERE feature = ? AND is_on = 0'
  )
    .bind(feature)
    .all<{ account_id: string }>();

  const offSet = new Set(offRows.results.map((r) => r.account_id));
  return people
    .filter((p) => p.isActive && (p.role === 'admin' || !offSet.has(p.id)))
    .map((p) => p.id);
}

export function handleSwitchesRequest(request: Request, env: SwitchesEnv): Promise<Response> {
  return serve('switches', request, () => route(request, env));
}

async function route(request: Request, env: SwitchesEnv): Promise<Response> {
  const url = new URL(request.url);
  const trimmed = url.pathname.replace(/^\/+|\/+$/g, '');
  const parts = trimmed ? trimmed.split('/') : [];

  if (parts.some((segment) => segment === '')) {
    throw new AppError(404, 'NOT_FOUND', 'Not found.');
  }

  if (request.method === 'GET' && parts.length === 2 && parts[1] === 'me') {
    const who = await requireUser(request, env);
    const features = who.role === 'admin' ? allOn() : await readAccountFeatures(env, who.id);
    return json({ ok: true, features });
  }

  if (request.method === 'GET' && parts.length === 1) {
    await requireAdmin(request, env);
    const people = await listPeople(env);
    const kids = people.filter((p) => p.role !== 'admin');
    const byAccount = new Map<string, FeatureMap>();
    for (const kid of kids) {
      byAccount.set(kid.id, allOn());
    }

    const rows = await env.DB.prepare(
      'SELECT account_id, feature, is_on FROM feature_switches'
    ).all<{ account_id: string; feature: string; is_on: number }>();

    for (const row of rows.results) {
      const map = byAccount.get(row.account_id);
      if (map && isFeature(row.feature)) {
        map[row.feature] = row.is_on === 1;
      }
    }

    const results = kids.map((kid) => ({
      id: kid.id,
      features: byAccount.get(kid.id) ?? allOn(),
    }));
    return json({ ok: true, people: results });
  }

  if (request.method === 'PUT' && parts.length === 3) {
    await requireAdmin(request, env);
    const accountId = safeDecode(parts[1]);
    const feature = safeDecode(parts[2]);

    if (!isFeature(feature)) {
      throw new AppError(400, 'UNKNOWN_FEATURE', 'There is nothing by that name to switch.');
    }

    const body = await readJson<{ isOn?: unknown }>(request);
    if (typeof body.isOn !== 'boolean') {
      throw new AppError(400, 'INVALID_SWITCH', 'Pick on or off.');
    }

    const people = await listPeople(env);
    const target = people.find((p) => p.id === accountId);
    if (!target) {
      throw new AppError(404, 'NOT_FOUND', 'Could not find that person.');
    }
    if (target.role === 'admin') {
      throw new AppError(400, 'CANNOT_SWITCH_ADMIN', "The grown-up's features are always on.");
    }

    await env.DB.prepare(
      `INSERT INTO feature_switches (account_id, feature, is_on, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(account_id, feature) DO UPDATE SET
         is_on = excluded.is_on,
         updated_at = excluded.updated_at`
    )
      .bind(target.id, feature, body.isOn ? 1 : 0, Date.now())
      .run();

    const features = await readAccountFeatures(env, target.id);
    return json({ ok: true, features });
  }

  throw new AppError(404, 'NOT_FOUND', 'Not found.');
}
