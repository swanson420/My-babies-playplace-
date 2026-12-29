import { AppError, logProblem } from '../shared/http.js';
import {
  bumpOrphanFile,
  bumpPendingR2Delete,
  clearPendingR2Delete,
  commitRestoredFile,
  deletePendingFileRow,
  getFileById,
  isFileInUseError,
  isR2KeyInUse,
  listOrphanFiles,
  listPendingR2Deletes,
  markFileDeleting,
  planDeleteFile,
  queuePendingR2Delete,
  reservePendingFile,
} from './db.js';
import { buildFileResponse, putToR2 } from './storage.js';
import { FILE_RULES } from './types.js';
import type {
  CleanupResult,
  FileKind,
  FileRecord,
  FilesEnv,
  UploadFileInput,
} from './types.js';
import { peekStart, validateAndResolveContentType } from './validation.js';

const AUTO_CLEANUP_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours
const AUTO_CLEANUP_BATCH_LIMIT = 5;

function generateFileId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `file_${hex}`;
}

function buildR2Key(kind: FileKind, fileId: string): string {
  return `${kind}/${fileId}`;
}

type FileBody = ReadableStream<Uint8Array> | ArrayBuffer | Uint8Array | null;

function openBody(body: FileBody): ReadableStream<Uint8Array> {
  const stream = body instanceof ReadableStream ? body : new Response(body as BodyInit | null).body;
  if (!stream) throw new AppError(400, 'INVALID_FILE_TYPE', 'That file looks empty.');
  return stream;
}

function requireValidLength(length: number | undefined, maxBytes: number): number {
  if (length === undefined || !Number.isInteger(length) || length <= 0) {
    throw new AppError(
      411,
      'SIZE_REQUIRED',
      'Please include a valid file size so we can save your upload safely.'
    );
  }
  if (length > maxBytes) {
    throw new AppError(413, 'FILE_TOO_LARGE', 'That file is larger than allowed.');
  }
  return length;
}

/** Clears a few old leftovers first. A problem doing that never stops the upload. */
async function tidyUp(env: FilesEnv): Promise<void> {
  await cleanupOrphans(env, AUTO_CLEANUP_MAX_AGE_MS, AUTO_CLEANUP_BATCH_LIMIT).catch((err) => {
    logProblem('files cleanup', err);
  });
}

/**
 * Reserves the space, then sends the bytes to R2. If that fails, the space is given back only
 * once the R2 object is deleted or queued for deletion. If neither works, the row stays
 * `pending` and cleanup finds it later, so nothing in R2 is ever forgotten.
 */
async function storePending(
  env: FilesEnv,
  row: Omit<FileRecord, 'status' | 'committedAt'>,
  first: Uint8Array[],
  rest: ReadableStream<Uint8Array>
): Promise<void> {
  await reservePendingFile(env, row);
  try {
    await putToR2(env.FILES_BUCKET, row.r2Key, first, rest, row.contentType, row.sizeBytes);
  } catch (err) {
    logProblem('files upload', err);
    try {
      await env.FILES_BUCKET.delete(row.r2Key).catch(() =>
        queuePendingR2Delete(env, row.r2Key, row.sizeBytes)
      );
      await deletePendingFileRow(env, row.id);
    } catch (cleanupErr) {
      logProblem('files upload cleanup', cleanupErr);
    }
    throw new AppError(502, 'UPLOAD_FAILED', 'That did not finish uploading. Please try again.');
  }
}

/**
 * Saves a new file as `pending`. The calling module then puts planCommitFile in the same batch
 * as its own record. `knownLength` is required when `body` is a stream.
 */
export async function uploadPendingFile(
  env: FilesEnv,
  input: UploadFileInput,
  body: FileBody,
  knownLength?: number
): Promise<FileRecord> {
  const inferred =
    body instanceof ArrayBuffer || body instanceof Uint8Array ? body.byteLength : undefined;
  const sizeBytes = requireValidLength(knownLength ?? inferred, FILE_RULES[input.kind].maxBytes);

  const { header, first, rest } = await peekStart(openBody(body));
  const contentType = validateAndResolveContentType(input.kind, input.originalName, header);
  await tidyUp(env);

  const id = generateFileId();
  const row = {
    id,
    r2Key: buildR2Key(input.kind, id),
    kind: input.kind,
    originalName: input.originalName,
    contentType,
    sizeBytes,
    scope: input.scope,
    ownerId: input.scope === 'personal' ? input.ownerId : null,
    createdBy: input.createdBy,
    createdAt: Date.now(),
  };
  await storePending(env, row, first, rest);
  return { ...row, status: 'pending', committedAt: null };
}

/**
 * Puts back one file from listFilesForBackup, with its original ID and dates.
 * It always gets a new place in R2, so an old delete still waiting to happen can't remove it.
 * Until all the bytes are in, it is `pending`, so a restore that stops halfway cleans itself up
 * and can be tried again.
 */
export async function restoreFile(
  env: FilesEnv,
  record: FileRecord,
  body: FileBody
): Promise<FileRecord> {
  requireValidLength(record.sizeBytes, FILE_RULES[record.kind].maxBytes);
  const there = await getFileById(env, record.id);
  if (there?.status === 'committed') {
    throw new AppError(409, 'FILE_ALREADY_THERE', 'That file is already here.');
  }

  const { first, rest } = await peekStart(openBody(body));
  await tidyUp(env);

  // An earlier try that got cut off isn't the file, so it goes and this one starts over.
  if (there) await env.DB.batch(planDeleteFile(env, record.id).statements);

  const r2Key = buildR2Key(record.kind, generateFileId());
  await storePending(env, { ...record, r2Key, createdAt: Date.now() }, first, rest);

  const committedAt = record.committedAt ?? record.createdAt;
  if (!(await commitRestoredFile(env, record.id, r2Key, record.createdAt, committedAt))) {
    throw new AppError(502, 'UPLOAD_FAILED', 'That did not finish uploading. Please try again.');
  }
  return { ...record, r2Key, status: 'committed', committedAt };
}

/**
 * Serves a committed file with ETag, If-None-Match (304), Range (206/416), and HEAD support.
 * Downstream modules verify who may see the file before calling this function.
 */
export async function getFileResponse(
  request: Request,
  env: FilesEnv,
  fileId: string
): Promise<Response> {
  const record = await getFileById(env, fileId);
  if (!record || record.status !== 'committed') {
    throw new AppError(404, 'FILE_NOT_FOUND', 'That file could not be found.');
  }
  return buildFileResponse(request, env.FILES_BUCKET, record);
}

/**
 * Deletes an R2 object and clears its entry from `r2_deletes` ONLY after R2 confirms deletion.
 * If any row in `files` still references `r2Key`, refuses to delete from R2 and leaves the
 * object untouched (clearing any stale `r2_deletes` entry for safety).
 */
export async function deleteFileObject(env: FilesEnv, r2Key: string): Promise<void> {
  if (await isR2KeyInUse(env, r2Key)) {
    await clearPendingR2Delete(env, r2Key);
    return;
  }
  await env.FILES_BUCKET.delete(r2Key);
  await clearPendingR2Delete(env, r2Key);
}

/**
 * Cleans up stale pending/deleting file rows and retries queued `r2_deletes`.
 * Stuck items (FK-blocked orphans or failing R2 deletes) are bumped to the back
 * of the queue via `created_at = Date.now()` so they never block newer items.
 */
export async function cleanupOrphans(
  env: FilesEnv,
  maxAgeMs: number,
  limit = 25
): Promise<CleanupResult> {
  const cutoffMs = Date.now() - Math.max(0, maxAgeMs);
  const orphans = await listOrphanFiles(env, cutoffMs, limit);
  let deletedCount = 0;

  for (const orphan of orphans) {
    if (orphan.status === 'pending') {
      const transitioned = await markFileDeleting(env, orphan.id);
      if (!transitioned) continue;
    }

    const plan = planDeleteFile(env, orphan.id);
    try {
      await env.DB.batch(plan.statements);
    } catch (err) {
      if (isFileInUseError(err)) {
        await bumpOrphanFile(env, orphan.id).catch(() => {});
        continue;
      }
      throw err;
    }

    deletedCount++;
  }

  const pendingDeletes = await listPendingR2Deletes(env, limit);
  let retriedDeletes = 0;

  for (const pending of pendingDeletes) {
    try {
      await deleteFileObject(env, pending.r2Key);
      retriedDeletes++;
    } catch (err) {
      await bumpPendingR2Delete(env, pending.r2Key).catch(() => {});
      logProblem('files cleanup', err);
    }
  }

  return { deletedCount, retriedDeletes };
}
