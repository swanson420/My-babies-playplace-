import { AppError } from '../shared/http.js';
import { FILE_RULES } from './types.js';
import type { FileKind } from './types.js';

const MAX_SNIFF_BYTES = 32;
const AUDIO_BMFF_BRANDS = new Set(['M4A ', 'M4B ', 'mp42', 'isom', 'dash']);

function getExtension(filename: string): string {
  const dot = filename.lastIndexOf('.');
  if (dot < 0) return '';
  return filename.slice(dot).toLowerCase();
}

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  if (bytes.byteLength < offset + signature.length) return false;
  for (let i = 0; i < signature.length; i++) {
    if (bytes[offset + i] !== signature[i]) return false;
  }
  return true;
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  if (bytes.byteLength < offset + length) return '';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(bytes[offset + i]);
  }
  return out;
}

function sniffImageContentType(header: Uint8Array): string | null {
  // JPEG: FF D8 FF
  if (startsWith(header, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (startsWith(header, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  // GIF: GIF87a or GIF89a
  if (
    startsWith(header, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) ||
    startsWith(header, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61])
  ) {
    return 'image/gif';
  }
  // WebP: RIFF....WEBP
  if (startsWith(header, [0x52, 0x49, 0x46, 0x46]) && readAscii(header, 8, 4) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

function sniffAudioContentType(header: Uint8Array): string | null {
  // MP3 with ID3v2 header
  if (startsWith(header, [0x49, 0x44, 0x33])) return 'audio/mpeg';

  // MP3 raw frame sync (11 set bits, valid MPEG version != 01, valid layer != 00)
  if (header.byteLength >= 2 && header[0] === 0xff && (header[1] & 0xe0) === 0xe0) {
    const versionBits = (header[1] >> 3) & 0x03;
    const layerBits = (header[1] >> 1) & 0x03;
    if (versionBits !== 0x01 && layerBits !== 0x00) {
      return 'audio/mpeg';
    }
  }

  // M4A / ISO BMFF container with ftyp box and allowed audio major brand
  if (header.byteLength >= 12 && readAscii(header, 4, 4) === 'ftyp') {
    const majorBrand = readAscii(header, 8, 4);
    if (AUDIO_BMFF_BRANDS.has(majorBrand)) {
      return 'audio/mp4';
    }
  }

  return null;
}

/**
 * Validates file extension and magic bytes for the given kind and returns
 * the canonical normalized Content-Type to store in D1 and R2.
 */
export function validateAndResolveContentType(
  kind: FileKind,
  originalName: string,
  header: Uint8Array
): string {
  const rule = FILE_RULES[kind];
  const ext = getExtension(originalName);

  if (rule.extensions.length > 0 && !rule.extensions.includes(ext)) {
    throw new AppError(
      400,
      'INVALID_FILE_TYPE',
      `That file type is not allowed for ${kind} uploads.`
    );
  }

  if (kind === 'game' || kind === 'save') {
    return 'application/octet-stream';
  }

  if (kind === 'image') {
    const detected = sniffImageContentType(header);
    if (!detected) {
      throw new AppError(400, 'INVALID_FILE_TYPE', 'That does not look like a valid image file.');
    }
    return detected;
  }

  const detected = sniffAudioContentType(header);
  if (!detected) {
    throw new AppError(400, 'INVALID_FILE_TYPE', 'That does not look like a valid audio file.');
  }
  return detected;
}

/**
 * Reads just enough of a file to tell what it is. `first` is what was read and `rest` is
 * everything after it, so nothing is lost and Cloudflare can copy the rest by itself.
 */
export async function peekStart(
  stream: ReadableStream<Uint8Array>
): Promise<{ header: Uint8Array; first: Uint8Array[]; rest: ReadableStream<Uint8Array> }> {
  const reader = stream.getReader();
  const first: Uint8Array[] = [];
  let total = 0;
  while (total < MAX_SNIFF_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value.byteLength > 0) {
      first.push(value);
      total += value.byteLength;
    }
  }
  reader.releaseLock();

  if (total === 0) {
    throw new AppError(400, 'INVALID_FILE_TYPE', 'That file looks empty.');
  }

  const header = new Uint8Array(Math.min(total, MAX_SNIFF_BYTES));
  let written = 0;
  for (const chunk of first) {
    const part = chunk.subarray(0, header.byteLength - written);
    header.set(part, written);
    written += part.byteLength;
  }
  return { header, first, rest: stream };
}
