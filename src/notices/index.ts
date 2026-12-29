import { requireUser } from '../accounts/index.js';
import { AppError, json, readJson, serve } from '../shared/http.js';
import { FEATURES, listFeatures } from '../switches/index.js';
import type { Feature, SwitchesEnv } from '../switches/index.js';
import { planReadNotice } from './plan.js';
import type { NoticeKind } from './plan.js';

export { noticesBackup } from './backup.js';
export { planForgetNotice, planNotice, planReadNotice } from './plan.js';
export type { NoticeKind, PlanNoticeInput } from './plan.js';

export interface NoticesEnv extends SwitchesEnv {}

export interface NoticeItem {
  key: string;
  kind: NoticeKind;
  feature: Feature | null;
  createdAt: number;
}

export type NoticeDots = Record<Feature | 'other', number>;

const MAX_SHOWN = 50;

export function handleNoticesRequest(request: Request, env: NoticesEnv): Promise<Response> {
  return serve('notices', request, async () => {
    const path = new URL(request.url).pathname;
    if (path === '/notices' && request.method === 'GET') return list(request, env);
    if (path === '/notices/read' && request.method === 'POST') return markRead(request, env);
    throw new AppError(404, 'NOT_FOUND', 'Not found.');
  });
}

/** Phones ask for this every few seconds, so it never writes. */
async function list(request: Request, env: NoticesEnv): Promise<Response> {
  const who = await requireUser(request, env);
  const [features, found] = await Promise.all([
    listFeatures(env, who.id),
    env.DB.prepare(
      `SELECT key, kind, feature, created_at AS createdAt
       FROM notices
       WHERE account_id = ?
       ORDER BY created_at DESC, key`
    )
      .bind(who.id)
      .all<NoticeItem>(),
  ]);

  // Dots for a feature that's off are kept, just not shown.
  const visible = found.results.filter((n) => n.feature === null || features[n.feature]);
  const dots = Object.fromEntries([...FEATURES, 'other'].map((name) => [name, 0])) as NoticeDots;
  for (const notice of visible) dots[notice.feature ?? 'other'] += 1;

  return json({ ok: true, notices: visible.slice(0, MAX_SHOWN), dots });
}

/** Clears one dot by `key`, or all of a feature's dots. Only ever the person's own. */
async function markRead(request: Request, env: NoticesEnv): Promise<Response> {
  const who = await requireUser(request, env);
  const { key, feature } = await readJson<{ key?: unknown; feature?: unknown }>(request);
  const invalid = () => new AppError(400, 'INVALID_NOTICE', 'Pick what to mark as read.');

  if ((key === undefined) === (feature === undefined)) throw invalid();

  if (key !== undefined) {
    if (typeof key !== 'string') throw invalid();
    const { statements } = planReadNotice(env, who.id, key);
    if (statements.length === 0) throw invalid();
    await env.DB.batch(statements);
  } else {
    if (!(FEATURES as readonly unknown[]).includes(feature)) throw invalid();
    await env.DB.prepare('DELETE FROM notices WHERE account_id = ? AND feature = ?')
      .bind(who.id, feature)
      .run();
  }
  return json({ ok: true });
}
