import { AppError } from '../shared/http.js';
import { TOTAL_QUOTA_BYTES } from './types.js';
import type {
  BackupFilePage,
  FileBatchPlan,
  FileKind,
  FileRecord,
  FileScope,
  FileStatus,
  FilesEnv,
  PendingR2Delete,
  StorageUsageSummary,
  UsageByKind,
} from './types.js';

interface FileRow {
  id: string;
  r2_key: string;
  kind: FileKind;
  original_name: string;
  content_type: string;
  size_bytes: number;
  scope: FileScope;
  owner_id: string | null;
  created_by: string;
  status: FileStatus;
  created_at: number;
  committed_at: number | null;
}

interface PendingR2DeleteRow {
  r2_key: string;
  size_bytes: number;
  created_at: number;
}

const FILE_COLUMNS = `
  id, r2_key, kind, original_name, content_type, size_bytes,
  scope, owner_id, created_by, status, created_at, committed_at
`;

function mapFileRow(row: FileRow): FileRecord {
  return {
    id: row.id,
    r2Key: row.r2_key,
    kind: row.kind,
    originalName: row.original_name,
    contentType: row.content_type,
    sizeBytes: row.size_bytes,
    scope: row.scope,
    ownerId: row.owner_id,
    createdBy: row.created_by,
    status: row.status,
    createdAt: row.created_at,
    committedAt: row.committed_at,
  };
}

/**
 * Atomically reserves quota across `files` (pending/committed) AND `r2_deletes`
 * (unconfirmed R2 deletions) using a single conditional INSERT.
 */
export async function reservePendingFile(
  env: FilesEnv,
  input: {
    id: string;
    r2Key: string;
    kind: FileKind;
    originalName: string;
    contentType: string;
    sizeBytes: number;
    scope: FileScope;
    ownerId: string | null;
    createdBy: string;
    createdAt: number;
  }
): Promise<void> {
  const result = await env.DB.prepare(
    `INSERT INTO files (
       id, r2_key, kind, original_name, content_type, size_bytes,
       scope, owner_id, created_by, status, created_at, committed_at
     )
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, NULL
     WHERE (
       COALESCE((SELECT SUM(size_bytes) FROM files WHERE status IN ('pending', 'committed')), 0)
       + COALESCE((SELECT SUM(size_bytes) FROM r2_deletes), 0)
       + ?
     ) <= ?`
  )
    .bind(
      input.id,
      input.r2Key,
      input.kind,
      input.originalName,
      input.contentType,
      input.sizeBytes,
      input.scope,
      input.ownerId,
      input.createdBy,
      input.createdAt,
      input.sizeBytes,
      TOTAL_QUOTA_BYTES
    )
    .run();

  if ((result.meta.changes ?? 0) === 0) {
    throw new AppError(
      507,
      'QUOTA_EXCEEDED',
      'Family storage is full (8 GB limit). Please remove something older first.'
    );
  }
}

export async function deletePendingFileRow(env: FilesEnv, fileId: string): Promise<void> {
  await env.DB.prepare(`DELETE FROM files WHERE id = ? AND status = 'pending'`)
    .bind(fileId)
    .run();
}

export function planCommitFile(
  env: FilesEnv,
  fileId: string,
  committedAt: number = Date.now()
): FileBatchPlan {
  return {
    statements: [
      env.DB.prepare(
        `UPDATE files
         SET status = 'committed', committed_at = ?
         WHERE id = ? AND status = 'pending'`
      ).bind(committedAt, fileId),
    ],
  };
}

/**
 * Queues the file's R2 key and size into `r2_deletes` and removes the `files` row
 * in the exact same D1 batch so an unconfirmed R2 object is never forgotten and
 * continues counting toward the 8 GB quota until R2 confirms deletion.
 */
export function planDeleteFile(env: FilesEnv, fileId: string): FileBatchPlan {
  const now = Date.now();
  return {
    statements: [
      env.DB.prepare(
        `INSERT OR IGNORE INTO r2_deletes (r2_key, size_bytes, created_at)
         SELECT r2_key, size_bytes, ? FROM files WHERE id = ?`
      ).bind(now, fileId),
      env.DB.prepare(`DELETE FROM files WHERE id = ?`).bind(fileId),
    ],
  };
}

/** Marks a restored file as saved, with its original dates. False if its row is gone. */
export async function commitRestoredFile(
  env: FilesEnv,
  fileId: string,
  r2Key: string,
  createdAt: number,
  committedAt: number
): Promise<boolean> {
  // The r2Key check is for a slow first try that finishes after a second one took over.
  const result = await env.DB.prepare(
    `UPDATE files
     SET status = 'committed', created_at = ?, committed_at = ?
     WHERE id = ? AND r2_key = ? AND status = 'pending'`
  )
    .bind(createdAt, committedAt, fileId, r2Key)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

/**
 * Queues an R2 key for deletion (or refreshes its size/timestamp if already queued)
 * when an upload rollback delete fails so the object is never forgotten.
 */
export async function queuePendingR2Delete(
  env: FilesEnv,
  r2Key: string,
  sizeBytes: number
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO r2_deletes (r2_key, size_bytes, created_at)
     VALUES (?, ?, ?)
     ON CONFLICT(r2_key) DO UPDATE SET
       size_bytes = excluded.size_bytes,
       created_at = excluded.created_at`
  )
    .bind(r2Key, sizeBytes, Date.now())
    .run();
}

/** Moves a failed `r2_deletes` entry to the back of the queue to prevent head-of-line blocking. */
export async function bumpPendingR2Delete(
  env: FilesEnv,
  r2Key: string
): Promise<void> {
  await env.DB.prepare(`UPDATE r2_deletes SET created_at = ? WHERE r2_key = ?`)
    .bind(Date.now(), r2Key)
    .run();
}

/** Moves an FK-blocked orphan file row to the back of the queue to prevent head-of-line blocking. */
export async function bumpOrphanFile(
  env: FilesEnv,
  fileId: string
): Promise<void> {
  await env.DB.prepare(`UPDATE files SET created_at = ? WHERE id = ?`)
    .bind(Date.now(), fileId)
    .run();
}

/** Returns true if any row in `files` (regardless of status) still references this `r2_key`. */
export async function isR2KeyInUse(
  env: FilesEnv,
  r2Key: string
): Promise<boolean> {
  const row = await env.DB.prepare(`SELECT 1 AS found FROM files WHERE r2_key = ? LIMIT 1`)
    .bind(r2Key)
    .first<{ found: number }>();
  return row !== null;
}

/** Anything the site knows about one file, or null. Its status may be `pending`. */
export async function getFileById(
  env: FilesEnv,
  fileId: string
): Promise<FileRecord | null> {
  const row = await env.DB.prepare(
    `SELECT ${FILE_COLUMNS} FROM files WHERE id = ?`
  )
    .bind(fileId)
    .first<FileRow>();

  return row ? mapFileRow(row) : null;
}

export async function getStorageUsage(env: FilesEnv): Promise<StorageUsageSummary> {
  const kindRows = await env.DB.prepare(
    `SELECT kind, COALESCE(SUM(size_bytes), 0) AS bytes, COUNT(*) AS count
     FROM files
     WHERE status IN ('pending', 'committed')
     GROUP BY kind`
  ).all<{ kind: FileKind; bytes: number; count: number }>();

  const pendingDeleteRow = await env.DB.prepare(
    `SELECT COALESCE(SUM(size_bytes), 0) AS bytes FROM r2_deletes`
  ).first<{ bytes: number }>();

  const byKindMap = new Map<FileKind, { bytes: number; count: number }>();
  for (const row of kindRows.results) {
    byKindMap.set(row.kind, { bytes: Number(row.bytes), count: Number(row.count) });
  }

  const kinds: FileKind[] = ['song', 'game', 'image', 'save'];
  const byKind: UsageByKind[] = kinds.map((kind) => ({
    kind,
    bytes: byKindMap.get(kind)?.bytes ?? 0,
    count: byKindMap.get(kind)?.count ?? 0,
  }));

  const fileBytes = byKind.reduce((sum, entry) => sum + entry.bytes, 0);
  const pendingDeleteBytes = Number(pendingDeleteRow?.bytes ?? 0);
  const totalBytes = fileBytes + pendingDeleteBytes;

  return {
    totalBytes,
    pendingDeleteBytes,
    quotaBytes: TOTAL_QUOTA_BYTES,
    remainingBytes: Math.max(0, TOTAL_QUOTA_BYTES - totalBytes),
    byKind,
  };
}

/** Returns true when D1 rejected a delete because another table still references the file. */
export function isFileInUseError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return /FOREIGN KEY constraint failed/i.test(err.message);
}

/**
 * Translates a D1 foreign-key error from `planDeleteFile` into a friendly 409 FILE_IN_USE.
 * Rethrows any other error untouched.
 */
export function rethrowIfFileInUse(err: unknown): never {
  if (isFileInUseError(err)) {
    throw new AppError(
      409,
      'FILE_IN_USE',
      'That file is still being used somewhere and cannot be deleted yet.'
    );
  }
  throw err;
}

/**
 * Keyset pagination ordered by id ASC for the Backup module.
 * Exports only `status = 'committed'` rows (skips transient `pending` and `deleting` rows).
 */
export async function listFilesForBackup(
  env: FilesEnv,
  cursor: string | null,
  limit: number
): Promise<BackupFilePage> {
  const safeLimit = Math.max(1, Math.min(Math.floor(limit), 100));
  const result = cursor
    ? await env.DB.prepare(
        `SELECT ${FILE_COLUMNS}
         FROM files
         WHERE status = 'committed' AND id > ?
         ORDER BY id ASC
         LIMIT ?`
      )
        .bind(cursor, safeLimit)
        .all<FileRow>()
    : await env.DB.prepare(
        `SELECT ${FILE_COLUMNS}
         FROM files
         WHERE status = 'committed'
         ORDER BY id ASC
         LIMIT ?`
      )
        .bind(safeLimit)
        .all<FileRow>();

  const items = result.results.map(mapFileRow);
  const nextCursor =
    items.length === safeLimit ? items[items.length - 1].id : null;

  return { items, nextCursor };
}

/** Lists stale pending/deleting file rows with a real SQL LIMIT. */
export async function listOrphanFiles(
  env: FilesEnv,
  cutoffMs: number,
  limit = 25
): Promise<FileRecord[]> {
  const safeLimit = Math.max(1, Math.min(Math.floor(limit), 100));
  const result = await env.DB.prepare(
    `SELECT ${FILE_COLUMNS}
     FROM files
     WHERE status IN ('pending', 'deleting') AND created_at <= ?
     ORDER BY created_at ASC
     LIMIT ?`
  )
    .bind(cutoffMs, safeLimit)
    .all<FileRow>();

  return result.results.map(mapFileRow);
}

/**
 * Atomically transitions a `pending` row to `deleting` before orphan cleanup.
 * Returns true if transitioned, false if another caller already committed or removed it.
 */
export async function markFileDeleting(
  env: FilesEnv,
  fileId: string
): Promise<boolean> {
  const result = await env.DB.prepare(
    `UPDATE files SET status = 'deleting' WHERE id = ? AND status = 'pending'`
  )
    .bind(fileId)
    .run();

  return (result.meta.changes ?? 0) > 0;
}

/** Lists queued R2 deletions that have not yet been confirmed by R2. */
export async function listPendingR2Deletes(
  env: FilesEnv,
  limit = 25
): Promise<PendingR2Delete[]> {
  const safeLimit = Math.max(1, Math.min(Math.floor(limit), 100));
  const result = await env.DB.prepare(
    `SELECT r2_key, size_bytes, created_at
     FROM r2_deletes
     ORDER BY created_at ASC
     LIMIT ?`
  )
    .bind(safeLimit)
    .all<PendingR2DeleteRow>();

  return result.results.map((row) => ({
    r2Key: row.r2_key,
    sizeBytes: row.size_bytes,
    createdAt: row.created_at,
  }));
}

/** Clears a key from `r2_deletes` ONLY after R2 confirms deletion. */
export async function clearPendingR2Delete(
  env: FilesEnv,
  r2Key: string
): Promise<void> {
  await env.DB.prepare(`DELETE FROM r2_deletes WHERE r2_key = ?`)
    .bind(r2Key)
    .run();
}
