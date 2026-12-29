import { listPeople, requireAdmin, requireUser } from '../accounts/index.js';
import { planForgetNotice, planNotice, planReadNotice } from '../notices/index.js';
import type { NoticesEnv } from '../notices/index.js';
import type { D1PreparedStatement } from '../shared/db.js';
import { AppError, json, readJson, safeDecode, serve } from '../shared/http.js';

export { brokenBackup } from './backup.js';

export interface BrokenEnv extends NoticesEnv {}

interface BrokenRow {
  id: string;
  reporter_id: string;
  text: string;
  screen: string;
  is_fixed: number;
  fixed_at: number | null;
  created_at: number;
}

export interface BrokenReport {
  id: string;
  reporterId: string;
  text: string;
  screen: string;
  isFixed: boolean;
  fixedAt: number | null;
  createdAt: number;
}

const MAX_ID_LENGTH = 128;
const MAX_TEXT_LENGTH = 500;
const MAX_SCREEN_LENGTH = 200;
const RESERVED_IDS = new Set(['mine', '.', '..']);
const SELECT_COLUMNS = 'id, reporter_id, text, screen, is_fixed, fixed_at, created_at';

function toReport(row: BrokenRow): BrokenReport {
  return {
    id: row.id,
    reporterId: row.reporter_id,
    text: row.text,
    screen: row.screen,
    isFixed: row.is_fixed === 1,
    fixedAt: row.fixed_at,
    createdAt: row.created_at,
  };
}

function brokenKey(id: string): string {
  return `broken:${id}`;
}

function fixedKey(id: string): string {
  return `fixed:${id}`;
}

function notFound(): AppError {
  return new AppError(404, 'NOT_FOUND', 'We could not find that report.');
}

function invalidReport(message: string): AppError {
  return new AppError(400, 'INVALID_REPORT', message);
}

function charLength(value: string): number {
  return Array.from(value).length;
}

function isValidReportId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_ID_LENGTH &&
    value.trim() === value &&
    !RESERVED_IDS.has(value) &&
    !/[\s/?#\\\u0000-\u001f\u007f]/.test(value)
  );
}

function isUniqueConstraintError(err: unknown): boolean {
  return err instanceof Error && /UNIQUE constraint failed|PRIMARY KEY/i.test(err.message);
}

async function getReportById(env: BrokenEnv, id: string): Promise<BrokenRow | null> {
  return env.DB.prepare(`SELECT ${SELECT_COLUMNS} FROM broken_reports WHERE id = ?`)
    .bind(id)
    .first<BrokenRow>();
}

async function handleCreate(request: Request, env: BrokenEnv): Promise<Response> {
  const who = await requireUser(request, env);
  const body = await readJson<Record<string, unknown>>(request);

  if (!isValidReportId(body.id)) {
    throw invalidReport('That report needs a valid ID.');
  }
  if (typeof body.text !== 'string' || charLength(body.text) > MAX_TEXT_LENGTH) {
    throw invalidReport('Please keep the note to 500 letters or fewer.');
  }
  if (typeof body.screen !== 'string' || charLength(body.screen) > MAX_SCREEN_LENGTH) {
    throw invalidReport('That screen name is not valid.');
  }

  const id = body.id;
  const text = body.text;
  const screen = body.screen;

  const existing = await getReportById(env, id);
  if (existing) {
    if (existing.reporter_id === who.id) {
      return json({ ok: true, report: toReport(existing) }, 200);
    }
    throw notFound();
  }

  const now = Date.now();
  const people = await listPeople(env);
  const parentIds = people
    .filter((person) => person.role === 'admin' && person.isActive && person.id !== who.id)
    .map((person) => person.id);

  const insertStmt = env.DB.prepare(
    'INSERT INTO broken_reports (id, reporter_id, text, screen, is_fixed, fixed_at, created_at) ' +
      'VALUES (?, ?, ?, ?, 0, NULL, ?)'
  ).bind(id, who.id, text, screen, now);

  const noticeStmts =
    parentIds.length > 0
      ? planNotice(env, { to: parentIds, kind: 'broken', feature: null, key: brokenKey(id) })
          .statements
      : [];

  try {
    await env.DB.batch([insertStmt, ...noticeStmts]);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      const winner = await getReportById(env, id);
      if (winner && winner.reporter_id === who.id) {
        return json({ ok: true, report: toReport(winner) }, 200);
      }
      if (winner) {
        throw notFound();
      }
    }
    throw err;
  }

  return json(
    {
      ok: true,
      report: {
        id,
        reporterId: who.id,
        text,
        screen,
        isFixed: false,
        fixedAt: null,
        createdAt: now,
      },
    },
    201
  );
}

async function handleListMine(request: Request, env: BrokenEnv): Promise<Response> {
  const who = await requireUser(request, env);
  const { results } = await env.DB.prepare(
    `SELECT ${SELECT_COLUMNS} FROM broken_reports WHERE reporter_id = ? ORDER BY created_at DESC`
  )
    .bind(who.id)
    .all<BrokenRow>();

  return json({ ok: true, reports: results.map(toReport) });
}

async function handleListAll(request: Request, env: BrokenEnv): Promise<Response> {
  await requireAdmin(request, env);
  const { results } = await env.DB.prepare(
    `SELECT ${SELECT_COLUMNS} FROM broken_reports ORDER BY is_fixed ASC, created_at DESC`
  ).all<BrokenRow>();

  return json({ ok: true, reports: results.map(toReport) });
}

async function handlePatch(request: Request, env: BrokenEnv, id: string): Promise<Response> {
  const who = await requireAdmin(request, env);
  const body = await readJson<Record<string, unknown>>(request);

  if (typeof body.isFixed !== 'boolean') {
    throw invalidReport('Please choose fixed or not fixed.');
  }

  const existing = await getReportById(env, id);
  if (!existing) throw notFound();

  const targetFixed = body.isFixed ? 1 : 0;
  if (existing.is_fixed === targetFixed) {
    return json({ ok: true, report: toReport(existing) });
  }

  const now = Date.now();
  const statements: D1PreparedStatement[] = [];

  if (body.isFixed) {
    statements.push(
      env.DB.prepare(
        'UPDATE broken_reports SET is_fixed = 1, fixed_at = ? WHERE id = ? AND is_fixed = 0'
      ).bind(now, id)
    );
    statements.push(...planReadNotice(env, who.id, brokenKey(id)).statements);
    if (existing.reporter_id !== who.id) {
      statements.push(
        ...planNotice(env, {
          to: [existing.reporter_id],
          kind: 'fixed',
          feature: null,
          key: fixedKey(id),
        }).statements
      );
    }
  } else {
    statements.push(
      env.DB.prepare(
        'UPDATE broken_reports SET is_fixed = 0, fixed_at = NULL WHERE id = ? AND is_fixed = 1'
      ).bind(id)
    );
    statements.push(...planForgetNotice(env, fixedKey(id)).statements);
  }

  await env.DB.batch(statements);

  const updated = await getReportById(env, id);
  if (!updated) {
    // Deleted while this was saving. Take back the dot, since there's nothing left to open.
    await env.DB.batch(planForgetNotice(env, fixedKey(id)).statements);
    throw notFound();
  }
  return json({ ok: true, report: toReport(updated) });
}

async function handleDelete(request: Request, env: BrokenEnv, id: string): Promise<Response> {
  await requireAdmin(request, env);

  const results = await env.DB.batch([
    env.DB.prepare('DELETE FROM broken_reports WHERE id = ?').bind(id),
    ...planForgetNotice(env, brokenKey(id)).statements,
    ...planForgetNotice(env, fixedKey(id)).statements,
  ]);

  if ((results[0]?.meta.changes ?? 0) === 0) {
    throw notFound();
  }

  return json({ ok: true });
}

export function handleBrokenRequest(request: Request, env: BrokenEnv): Promise<Response> {
  return serve('broken', request, async () => {
    const method = request.method;
    const parts = new URL(request.url).pathname.split('/').filter(Boolean);

    if (parts.length === 1 && parts[0] === 'broken') {
      if (method === 'POST') return handleCreate(request, env);
      if (method === 'GET') return handleListAll(request, env);
      throw notFound();
    }

    if (parts.length === 2 && parts[0] === 'broken') {
      if (parts[1] === 'mine' && method === 'GET') {
        return handleListMine(request, env);
      }
      const id = safeDecode(parts[1]);
      if (method === 'PATCH') return handlePatch(request, env, id);
      if (method === 'DELETE') return handleDelete(request, env, id);
      throw notFound();
    }

    throw notFound();
  });
}
