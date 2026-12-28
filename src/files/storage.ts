import { AppError } from '../shared/http.js';
import type { FileRecord, R2Bucket } from './types.js';

/** Built into Cloudflare. It fails unless exactly `length` bytes go through it. */
declare const FixedLengthStream: new (length: number) => {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
};

/**
 * Sends a file to R2. If its real size is not `length`, this fails and R2 keeps nothing.
 * Only `first` is copied by our code. Cloudflare moves the rest itself, which matters because
 * the free plan allows very little computing time for each request.
 */
export async function putToR2(
  bucket: R2Bucket,
  key: string,
  first: Uint8Array[],
  rest: ReadableStream<Uint8Array>,
  contentType: string,
  length: number
): Promise<void> {
  const fixed = new FixedLengthStream(length);
  const feed = async () => {
    const writer = fixed.writable.getWriter();
    try {
      for (const chunk of first) await writer.write(chunk);
    } catch (err) {
      await writer.abort(err).catch(() => {});
      throw err;
    }
    writer.releaseLock();
    await rest.pipeTo(fixed.writable);
  };
  await Promise.all([
    bucket.put(key, fixed.readable, { httpMetadata: { contentType } }),
    feed(),
  ]);
}

function normalizeEtag(etag: string): string {
  return etag.replace(/^W\//i, '').trim();
}

export function matchesIfNoneMatch(headerValue: string | null, etag: string): boolean {
  if (!headerValue) return false;
  const target = normalizeEtag(etag);
  return headerValue
    .split(',')
    .map((part) => part.trim())
    .some((candidate) => candidate === '*' || normalizeEtag(candidate) === target);
}

interface ParsedRange {
  offset: number;
  length: number;
  end: number;
}

function parseSingleByteRange(headerValue: string, totalSize: number): ParsedRange | 'unsatisfiable' | null {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(headerValue.trim());
  if (!match) return null;

  const [, rawStart, rawEnd] = match;
  if (rawStart === '' && rawEnd === '') return 'unsatisfiable';
  if (totalSize === 0) return 'unsatisfiable';

  if (rawStart === '') {
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return 'unsatisfiable';
    const length = Math.min(totalSize, suffix);
    const offset = totalSize - length;
    return { offset, length, end: totalSize - 1 };
  }

  const start = Number(rawStart);
  if (!Number.isSafeInteger(start) || start < 0 || start >= totalSize) {
    return 'unsatisfiable';
  }

  if (rawEnd === '') {
    return { offset: start, length: totalSize - start, end: totalSize - 1 };
  }

  const end = Number(rawEnd);
  if (!Number.isSafeInteger(end) || end < start) return 'unsatisfiable';
  const clampedEnd = Math.min(end, totalSize - 1);
  return { offset: start, length: clampedEnd - start + 1, end: clampedEnd };
}

/**
 * Builds an HTTP response for a committed file with ETag, If-None-Match (304),
 * Range / If-Range (206 / 416), and HEAD support.
 */
export async function buildFileResponse(
  request: Request,
  bucket: R2Bucket,
  record: FileRecord
): Promise<Response> {
  const method = request.method.toUpperCase();
  const meta = await bucket.head(record.r2Key);
  if (!meta) {
    throw new AppError(404, 'FILE_NOT_FOUND', 'That file could not be found.');
  }

  // R2 gives the bare value, and browsers only accept it in quotes.
  const etag = `"${meta.etag}"`;
  const baseHeaders = new Headers({
    'content-type': record.contentType,
    etag,
    'accept-ranges': 'bytes',
    'cache-control': 'private, max-age=3600',
  });

  if (matchesIfNoneMatch(request.headers.get('if-none-match'), etag)) {
    return new Response(null, { status: 304, headers: baseHeaders });
  }

  const rangeHeader = request.headers.get('range');
  const ifRange = request.headers.get('if-range');
  const shouldApplyRange =
    Boolean(rangeHeader) &&
    (!ifRange || normalizeEtag(ifRange) === normalizeEtag(etag));

  if (shouldApplyRange && rangeHeader) {
    const parsed = parseSingleByteRange(rangeHeader, meta.size);
    if (parsed === 'unsatisfiable') {
      baseHeaders.set('content-range', `bytes */${meta.size}`);
      return new Response(null, { status: 416, headers: baseHeaders });
    }
    if (parsed) {
      baseHeaders.set('content-range', `bytes ${parsed.offset}-${parsed.end}/${meta.size}`);
      baseHeaders.set('content-length', String(parsed.length));
      if (method === 'HEAD') {
        return new Response(null, { status: 206, headers: baseHeaders });
      }
      const obj = await bucket.get(record.r2Key, {
        range: { offset: parsed.offset, length: parsed.length },
      });
      if (!obj) {
        throw new AppError(404, 'FILE_NOT_FOUND', 'That file could not be found.');
      }
      return new Response(obj.body, { status: 206, headers: baseHeaders });
    }
  }

  baseHeaders.set('content-length', String(meta.size));
  if (method === 'HEAD') {
    return new Response(null, { status: 200, headers: baseHeaders });
  }

  const obj = await bucket.get(record.r2Key);
  if (!obj) {
    throw new AppError(404, 'FILE_NOT_FOUND', 'That file could not be found.');
  }
  return new Response(obj.body, { status: 200, headers: baseHeaders });
}
