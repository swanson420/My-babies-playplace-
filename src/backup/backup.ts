import { accountsBackup, requireAdmin, requireEmptySite } from '../accounts/index.js';
import type { AccountsEnv } from '../accounts/index.js';
import { arcadeBackup } from '../arcade/index.js';
import type { ArcadeEnv } from '../arcade/index.js';
import { boardBackup } from '../board/index.js';
import type { BoardEnv } from '../board/index.js';
import { brokenBackup } from '../broken/index.js';
import type { BrokenEnv } from '../broken/index.js';
import { chatBackup } from '../chat/index.js';
import type { ChatEnv } from '../chat/index.js';
import { coinsBackup } from '../coins/index.js';
import type { CoinsEnv } from '../coins/index.js';
import { drawingsBackup } from '../drawings/index.js';
import type { DrawingsEnv } from '../drawings/index.js';
import { FILE_RULES, getFileResponse, listFilesForBackup, restoreFile } from '../files/index.js';
import type { FileRecord, FilesEnv } from '../files/index.js';
import { gamesBackup } from '../games/index.js';
import type { GamesEnv } from '../games/index.js';
import { journalsBackup } from '../journals/index.js';
import type { JournalsEnv } from '../journals/index.js';
import { musicBackup } from '../music/index.js';
import type { MusicEnv } from '../music/index.js';
import { noticesBackup } from '../notices/index.js';
import type { NoticesEnv } from '../notices/index.js';
import { roomsBackup } from '../rooms/index.js';
import type { RoomsEnv } from '../rooms/index.js';
import { savesBackup } from '../saves/index.js';
import type { SavesEnv } from '../saves/index.js';
import { switchesBackup } from '../switches/index.js';
import type { SwitchesEnv } from '../switches/index.js';
import type { BackupPart, BackupRow } from '../shared/backup.js';
import { AppError, json, readJson, safeDecode } from '../shared/http.js';
import { seal, unseal } from '../shared/seal.js';

export interface BackupEnv
  extends AccountsEnv,
    FilesEnv,
    SwitchesEnv,
    NoticesEnv,
    BrokenEnv,
    ChatEnv,
    CoinsEnv,
    GamesEnv,
    DrawingsEnv,
    RoomsEnv,
    BoardEnv,
    ArcadeEnv,
    SavesEnv,
    MusicEnv,
    JournalsEnv {}

export const BACKUP_VERSION = 1;
const PAGE_LIMIT = 20;

/**
 * Restore order: accounts first, then files (handled via /backup/files), then
 * every other module's tables in dependency order.
 */
const RESTORE_PARTS: BackupPart[] = [
  ...accountsBackup,
  ...switchesBackup,
  ...noticesBackup,
  ...brokenBackup,
  ...chatBackup,
  ...coinsBackup,
  ...gamesBackup,
  ...drawingsBackup,
  ...roomsBackup,
  ...boardBackup,
  ...arcadeBackup,
  ...savesBackup,
  ...musicBackup,
  ...journalsBackup,
];

/** Saving goes in the opposite order so anything referenced is saved after it. */
const SAVING_PARTS: BackupPart[] = [...RESTORE_PARTS].reverse();

const PARTS_BY_NAME = new Map<string, BackupPart>(RESTORE_PARTS.map((p) => [p.name, p]));
const ACCOUNT_PART_NAMES = new Set(accountsBackup.map((p) => p.name));

function sealLabel(partName: string): string {
  return `backup:${partName}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateRows(raw: unknown): BackupRow[] {
  if (!Array.isArray(raw)) {
    throw new AppError(400, 'INVALID_BACKUP', 'Backup rows must be a list.');
  }
  if (raw.length > PAGE_LIMIT) {
    throw new AppError(400, 'INVALID_BACKUP', `Send at most ${PAGE_LIMIT} rows at a time.`);
  }
  for (const row of raw) {
    if (!isPlainObject(row)) {
      throw new AppError(400, 'INVALID_BACKUP', 'Every backup row must be an object.');
    }
    if (Object.values(row).some((v) => v !== null && typeof v !== 'string' && typeof v !== 'number')) {
      throw new AppError(400, 'INVALID_BACKUP', 'Backup rows can only hold text and numbers.');
    }
  }
  return raw as BackupRow[];
}

function validateFileRecord(raw: unknown): FileRecord {
  if (!isPlainObject(raw)) {
    throw new AppError(400, 'INVALID_BACKUP', 'File record is missing or invalid.');
  }
  const requiredStrings = ['id', 'kind', 'originalName', 'contentType', 'scope', 'createdBy'];
  for (const key of requiredStrings) {
    if (typeof raw[key] !== 'string' || (raw[key] as string).length === 0) {
      throw new AppError(400, 'INVALID_BACKUP', 'File record is missing required fields.');
    }
  }
  if (
    typeof raw.sizeBytes !== 'number' ||
    !Number.isInteger(raw.sizeBytes) ||
    raw.sizeBytes < 0 ||
    typeof raw.createdAt !== 'number' ||
    !Number.isFinite(raw.createdAt)
  ) {
    throw new AppError(400, 'INVALID_BACKUP', 'File record has invalid size or date.');
  }
  const isPersonal = raw.scope === 'personal' && typeof raw.ownerId === 'string';
  const isFamily = raw.scope === 'family' && raw.ownerId === null;
  if (
    !Object.hasOwn(FILE_RULES, raw.kind as string) ||
    !(isPersonal || isFamily) ||
    !(raw.committedAt === null || Number.isInteger(raw.committedAt))
  ) {
    throw new AppError(400, 'INVALID_BACKUP', 'File record is damaged.');
  }
  return raw as unknown as FileRecord;
}

/** The database refused the row itself. Anything else, like a lost connection, is worth trying again. */
function isRefusedRow(err: unknown): boolean {
  return err instanceof Error && /constraint|datatype mismatch/i.test(err.message);
}

async function restoreBatchWithFallback(
  env: BackupEnv,
  part: BackupPart,
  rows: BackupRow[]
): Promise<{ restored: number; skipped: Array<{ index: number; error: string }> }> {
  if (rows.length === 0) {
    return { restored: 0, skipped: [] };
  }

  const statements = part.planRestore(env, rows);
  try {
    await env.DB.batch(statements);
    return { restored: rows.length, skipped: [] };
  } catch (batchErr) {
    if (!isRefusedRow(batchErr)) throw batchErr;
    // One bad row shouldn't stop the rest of the page.
    let restored = 0;
    const skipped: Array<{ index: number; error: string }> = [];
    for (let i = 0; i < rows.length; i++) {
      try {
        const single = part.planRestore(env, [rows[i]]);
        await env.DB.batch(single);
        restored++;
      } catch (err) {
        if (!isRefusedRow(err)) throw err;
        skipped.push({ index: i, error: (err as Error).message.slice(0, 120) });
      }
    }
    return { restored, skipped };
  }
}

async function handleListParts(request: Request, env: BackupEnv): Promise<Response> {
  await requireAdmin(request, env);
  return json({
    ok: true,
    version: BACKUP_VERSION,
    parts: SAVING_PARTS.map((p) => ({ name: p.name, isPrivate: p.isPrivate })),
  });
}

async function handleReadPart(request: Request, env: BackupEnv, partName: string): Promise<Response> {
  await requireAdmin(request, env);
  const part = PARTS_BY_NAME.get(partName);
  if (!part) {
    throw new AppError(404, 'UNKNOWN_PART', 'That backup part does not exist.');
  }

  const afterParam = new URL(request.url).searchParams.get('after');
  let after = 0;
  if (afterParam !== null && afterParam !== '') {
    if (!/^\d+$/.test(afterParam)) {
      throw new AppError(400, 'INVALID_BACKUP', 'That after value is not valid.');
    }
    after = Number(afterParam);
    if (!Number.isSafeInteger(after)) {
      throw new AppError(400, 'INVALID_BACKUP', 'That after value is not valid.');
    }
  }

  const page = await part.read(env, after, PAGE_LIMIT);
  if (part.isPrivate) {
    const sealed = await seal(env.PRIVATE_SECRET, sealLabel(part.name), JSON.stringify(page.rows));
    return json({ ok: true, next: page.next, sealed });
  }
  return json({ ok: true, next: page.next, rows: page.rows });
}

async function handleListFiles(request: Request, env: BackupEnv): Promise<Response> {
  await requireAdmin(request, env);
  const cursorParam = new URL(request.url).searchParams.get('cursor');
  const cursor = cursorParam && cursorParam.length > 0 ? cursorParam : null;
  const page = await listFilesForBackup(env, cursor, PAGE_LIMIT);
  return json({ ok: true, files: page.items, nextCursor: page.nextCursor });
}

async function handleGetFile(request: Request, env: BackupEnv, fileId: string): Promise<Response> {
  await requireAdmin(request, env);
  return getFileResponse(request, env, fileId);
}

async function handleRestorePeople(request: Request, env: BackupEnv): Promise<Response> {
  const body = await readJson<Record<string, unknown>>(request);
  const setupCode = typeof body.setupCode === 'string' ? body.setupCode : '';
  await requireEmptySite(setupCode, env);

  const rows = validateRows(body.rows);
  // This only works once, so it's everybody or nobody, and somebody has to be able to log in after.
  if (!rows.some((row) => row.role === 'admin' && row.is_active === 1)) {
    throw new AppError(400, 'INVALID_BACKUP', 'This backup has no parent in it.');
  }
  try {
    await env.DB.batch(accountsBackup.flatMap((part) => part.planRestore(env, rows)));
  } catch (err) {
    if (!isRefusedRow(err)) throw err;
    throw new AppError(400, 'INVALID_BACKUP', 'The people in this backup are damaged. Nothing was changed.');
  }
  return json({ ok: true });
}

async function handleRestoreFile(request: Request, env: BackupEnv): Promise<Response> {
  await requireAdmin(request, env);
  const recordParam = new URL(request.url).searchParams.get('record');
  if (!recordParam) {
    throw new AppError(400, 'INVALID_BACKUP', 'Missing file record.');
  }

  let parsedRecord: unknown;
  try {
    parsedRecord = JSON.parse(recordParam);
  } catch {
    throw new AppError(400, 'INVALID_BACKUP', 'Could not read the file record.');
  }
  const record = validateFileRecord(parsedRecord);

  try {
    await restoreFile(env, record, request.body);
  } catch (err) {
    if (err instanceof AppError && err.body.code === 'FILE_ALREADY_THERE') {
      return json({ ok: true, skipped: true });
    }
    if (isRefusedRow(err)) {
      throw new AppError(400, 'INVALID_BACKUP', 'File record is damaged.');
    }
    throw err;
  }

  return json({ ok: true });
}

async function handleRestorePart(request: Request, env: BackupEnv, partName: string): Promise<Response> {
  await requireAdmin(request, env);

  // accounts must only go back through POST /backup/people
  if (ACCOUNT_PART_NAMES.has(partName)) {
    throw new AppError(404, 'UNKNOWN_PART', 'That backup part does not exist.');
  }

  const part = PARTS_BY_NAME.get(partName);
  if (!part) {
    throw new AppError(404, 'UNKNOWN_PART', 'That backup part does not exist.');
  }

  const body = await readJson<Record<string, unknown>>(request);
  let rows: BackupRow[];

  if (part.isPrivate) {
    if (typeof body.sealed !== 'string' || body.sealed.length === 0) {
      throw new AppError(400, 'INVALID_BACKUP', 'This part must be sent sealed.');
    }
    let opened: string;
    try {
      opened = await unseal(env.PRIVATE_SECRET, sealLabel(part.name), body.sealed);
    } catch {
      throw new AppError(400, 'INVALID_BACKUP', 'That part could not be opened. It is damaged, or PRIVATE_SECRET is not the same as before.');
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(opened);
    } catch {
      throw new AppError(400, 'INVALID_BACKUP', 'That sealed backup part was damaged.');
    }
    rows = validateRows(parsed);
  } else {
    rows = validateRows(body.rows);
  }

  const result = await restoreBatchWithFallback(env, part, rows);
  return json({ ok: true, restored: result.restored, skipped: result.skipped });
}

export async function routeBackupRequest(request: Request, env: BackupEnv): Promise<Response> {
  const url = new URL(request.url);
  const rawSegments = url.pathname.replace(/^\/+|\/+$/g, '').split('/');
  if (rawSegments[0] !== 'backup') {
    throw new AppError(404, 'NOT_FOUND', 'Not found.');
  }
  const segments = rawSegments.slice(1);
  if (segments.some((s) => s.length === 0)) {
    throw new AppError(404, 'NOT_FOUND', 'Not found.');
  }

  const method = request.method;

  if (segments.length === 1 && segments[0] === 'parts' && method === 'GET') {
    return handleListParts(request, env);
  }

  if (segments.length === 2 && segments[0] === 'parts') {
    const partName = safeDecode(segments[1]);
    if (method === 'GET') return handleReadPart(request, env, partName);
    if (method === 'POST') return handleRestorePart(request, env, partName);
    throw new AppError(404, 'NOT_FOUND', 'Not found.');
  }

  if (segments.length === 1 && segments[0] === 'files') {
    if (method === 'GET') return handleListFiles(request, env);
    if (method === 'POST') return handleRestoreFile(request, env);
    throw new AppError(404, 'NOT_FOUND', 'Not found.');
  }

  if (segments.length === 2 && segments[0] === 'files' && method === 'GET') {
    return handleGetFile(request, env, safeDecode(segments[1]));
  }

  if (segments.length === 1 && segments[0] === 'people' && method === 'POST') {
    return handleRestorePeople(request, env);
  }

  throw new AppError(404, 'NOT_FOUND', 'Not found.');
}
