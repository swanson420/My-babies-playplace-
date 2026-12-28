import { requireAdmin } from '../accounts/index.js';
import { AppError, json, serve } from '../shared/http.js';
import {
  getFileById,
  getStorageUsage,
  isFileInUseError,
  listFilesForBackup,
  planCommitFile,
  planDeleteFile,
  rethrowIfFileInUse,
} from './db.js';
import {
  cleanupOrphans,
  deleteFileObject,
  getFileResponse,
  restoreFile,
  uploadPendingFile,
} from './service.js';
import { FILE_RULES, TOTAL_QUOTA_BYTES } from './types.js';
import type {
  BackupFilePage,
  CleanupResult,
  FileBatchPlan,
  FileKind,
  FileRecord,
  FileScope,
  FileStatus,
  FilesEnv,
  FilesErrorCode,
  PendingR2Delete,
  R2Bucket,
  R2GetOptions,
  R2ObjectBody,
  R2ObjectMetadata,
  R2PutOptions,
  StorageUsageSummary,
  UploadFileInput,
  UsageByKind,
} from './types.js';

export {
  FILE_RULES,
  TOTAL_QUOTA_BYTES,
  planCommitFile,
  planDeleteFile,
  uploadPendingFile,
  restoreFile,
  getFileById,
  getFileResponse,
  deleteFileObject,
  cleanupOrphans,
  getStorageUsage,
  listFilesForBackup,
  isFileInUseError,
  rethrowIfFileInUse,
};

export type {
  FileKind,
  FileScope,
  FileStatus,
  FileRecord,
  PendingR2Delete,
  FilesEnv,
  R2Bucket,
  R2ObjectMetadata,
  R2ObjectBody,
  R2GetOptions,
  R2PutOptions,
  FileBatchPlan,
  UploadFileInput,
  UsageByKind,
  StorageUsageSummary,
  BackupFilePage,
  CleanupResult,
  FilesErrorCode,
};

const DEFAULT_ORPHAN_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours
const MIN_ORPHAN_MAX_AGE_MS = 60 * 60 * 1000; // 1 hour

/**
 * HTTP router for the Files module (`/files/*`).
 * Wrapped in `serve('files', request, async () => { ... })`:
 * - No outer try/catch, and never returns null.
 * - Only admin-only maintenance routes are exposed (`GET /files/usage`, `POST /files/cleanup`).
 * - Unknown addresses throw `AppError(404, 'NOT_FOUND', ...)`.
 */
export function handleFilesRequest(
  request: Request,
  env: FilesEnv
): Promise<Response> {
  return serve('files', request, async () => {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();

    // GET /files/usage — admin only
    if (pathname === '/files/usage') {
      if (method !== 'GET') {
        throw new AppError(405, 'METHOD_NOT_ALLOWED', 'That method is not supported here.');
      }
      await requireAdmin(request, env);
      const usage = await getStorageUsage(env);
      return json({ ok: true, ...usage });
    }

    // POST /files/cleanup — admin only
    if (pathname === '/files/cleanup') {
      if (method !== 'POST') {
        throw new AppError(405, 'METHOD_NOT_ALLOWED', 'That method is not supported here.');
      }
      await requireAdmin(request, env);
      let maxAgeMs = DEFAULT_ORPHAN_MAX_AGE_MS;
      const contentType = request.headers.get('content-type') ?? '';
      if (contentType.includes('application/json')) {
        const body = (await request.json().catch(() => null)) as { maxAgeMs?: unknown } | null;
        if (body && body.maxAgeMs !== undefined) {
          if (typeof body.maxAgeMs !== 'number' || !Number.isFinite(body.maxAgeMs) || body.maxAgeMs < 0) {
            throw new AppError(400, 'INVALID_AGE', 'Please provide a valid non-negative maxAgeMs.');
          }
          maxAgeMs = Math.max(MIN_ORPHAN_MAX_AGE_MS, body.maxAgeMs);
        }
      }
      const result = await cleanupOrphans(env, maxAgeMs);
      return json({ ok: true, ...result });
    }

    throw new AppError(404, 'NOT_FOUND', 'That address does not exist.');
  });
}
