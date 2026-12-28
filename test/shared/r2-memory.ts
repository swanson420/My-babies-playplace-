import type { R2Bucket, R2ObjectMetadata } from '../../src/files/index.js';

/** Streams from here have a known length, which is what real R2 asks for. */
const sized = new WeakSet<ReadableStream>();

/** Cloudflare has FixedLengthStream built in and Node doesn't. This copies how it behaves. */
export function installFixedLengthStreamPolyfill(): void {
  const scope = globalThis as unknown as { FixedLengthStream?: unknown };
  if (scope.FixedLengthStream) return;
  scope.FixedLengthStream = class {
    readable: ReadableStream<Uint8Array>;
    writable: WritableStream<Uint8Array>;
    constructor(length: number) {
      let seen = 0;
      const pipe = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          seen += chunk.byteLength;
          if (seen > length) throw new TypeError('Attempt to write too many bytes through a FixedLengthStream.');
          controller.enqueue(chunk);
        },
        flush() {
          if (seen < length) throw new TypeError('FixedLengthStream did not see all expected bytes before close().');
        },
      });
      this.readable = pipe.readable;
      this.writable = pipe.writable;
      sized.add(pipe.readable);
    }
  };
}

/** R2 that lives in memory. A failed put leaves nothing behind, the same as the real one. */
export function createMemoryR2Bucket(): R2Bucket {
  const objects = new Map<string, { bytes: Uint8Array; meta: R2ObjectMetadata }>();
  let version = 0;
  return {
    async put(key, value, options) {
      if (value instanceof ReadableStream && !sized.has(value)) {
        throw new TypeError('Provided readable stream must have a known length (use FixedLengthStream).');
      }
      const bytes = new Uint8Array(await new Response(value as BodyInit).arrayBuffer());
      const meta = { key, size: bytes.byteLength, etag: `etag${++version}`, httpMetadata: options?.httpMetadata };
      objects.set(key, { bytes, meta });
      return meta;
    },
    async head(key) {
      return objects.get(key)?.meta ?? null;
    },
    async get(key, options) {
      const found = objects.get(key);
      if (!found) return null;
      const range = (options?.range ?? {}) as { offset?: number; length?: number };
      const start = range.offset ?? 0;
      const part = found.bytes.slice(start, range.length === undefined ? undefined : start + range.length);
      return { ...found.meta, body: new Response(part).body! };
    },
    async delete(keys) {
      for (const key of [keys].flat()) objects.delete(key);
    },
  };
}
