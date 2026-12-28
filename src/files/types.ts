import type { AccountsEnv } from '../accounts/index.js';
import type { D1PreparedStatement } from '../shared/db.js';

export type FileKind = 'song' | 'game' | 'image' | 'save';
export type FileScope = 'personal' | 'family';
export type FileStatus = 'pending' | 'committed' | 'deleting';

export const TOTAL_QUOTA_BYTES = 8 * 1024 * 1024 * 1024; // 8 GB

export interface FileRule {
  maxBytes: number;
  extensions: readonly string[];
  sniffMagicBytes: boolean;
}

export const FILE_RULES: Record<FileKind, FileRule> = {
  song: {
    maxBytes: 15 * 1024 * 1024, // 15 MB
    extensions: ['.mp3', '.m4a'],
    sniffMagicBytes: true,
  },
  game: {
    maxBytes: 40 * 1024 * 1024, // 40 MB
    extensions: ['.sfc', '.smc', '.gba'],
    sniffMagicBytes: false,
  },
  image: {
    maxBytes: 5 * 1024 * 1024, // 5 MB
    extensions: ['.jpg', '.jpeg', '.png', '.webp', '.gif'],
    sniffMagicBytes: true,
  },
  save: {
    maxBytes: 5 * 1024 * 1024, // 5 MB
    extensions: [],
    sniffMagicBytes: false,
  },
};

export type FilesErrorCode =
  | 'INVALID_FILE_TYPE'
  | 'FILE_TOO_LARGE'
  | 'SIZE_REQUIRED'
  | 'QUOTA_EXCEEDED'
  | 'UPLOAD_FAILED'
  | 'FILE_NOT_FOUND'
  | 'FILE_IN_USE'
  | 'FILE_ALREADY_THERE'
  | 'INVALID_AGE'
  | 'NOT_FOUND'
  | 'METHOD_NOT_ALLOWED';

export interface R2ObjectMetadata {
  key: string;
  size: number;
  etag: string;
  httpMetadata?: {
    contentType?: string;
  };
}

export interface R2ObjectBody extends R2ObjectMetadata {
  body: ReadableStream<Uint8Array>;
  range?: {
    offset: number;
    length: number;
  };
}

export interface R2GetOptions {
  range?:
    | { offset?: number; length?: number }
    | { suffix: number };
}

export interface R2PutOptions {
  httpMetadata?: {
    contentType?: string;
  };
}

export interface R2Bucket {
  put(
    key: string,
    value: ReadableStream<Uint8Array> | ArrayBuffer | ArrayBufferView | string,
    options?: R2PutOptions
  ): Promise<R2ObjectMetadata>;
  head(key: string): Promise<R2ObjectMetadata | null>;
  get(key: string, options?: R2GetOptions): Promise<R2ObjectBody | null>;
  delete(keys: string | string[]): Promise<void>;
}

export interface FilesEnv extends AccountsEnv {
  FILES_BUCKET: R2Bucket;
}

export interface FileRecord {
  id: string;
  r2Key: string;
  kind: FileKind;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  scope: FileScope;
  ownerId: string | null;
  createdBy: string;
  status: FileStatus;
  createdAt: number;
  committedAt: number | null;
}

export interface PendingR2Delete {
  r2Key: string;
  sizeBytes: number;
  createdAt: number;
}

export interface FileBatchPlan {
  statements: D1PreparedStatement[];
}

export interface UploadFileInput {
  kind: FileKind;
  originalName: string;
  declaredContentType?: string | null;
  scope: FileScope;
  ownerId: string | null;
  createdBy: string;
}

export interface UsageByKind {
  kind: FileKind;
  bytes: number;
  count: number;
}

export interface StorageUsageSummary {
  totalBytes: number;
  pendingDeleteBytes: number;
  quotaBytes: number;
  remainingBytes: number;
  byKind: UsageByKind[];
}

export interface BackupFilePage {
  items: FileRecord[];
  nextCursor: string | null;
}

export interface CleanupResult {
  deletedCount: number;
  retriedDeletes: number;
}
