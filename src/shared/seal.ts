/** Locks text so it can only be read with the server's secret. For journals and private backups. */

const encoder = new TextEncoder();

async function keyFrom(secret: string): Promise<CryptoKey> {
  if (!secret) throw new Error('PRIVATE_SECRET is not set');
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode(secret));
  return crypto.subtle.importKey('raw', hash, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/**
 * `label` says what this is and whose, such as `journal:kid1:entry5`. Opening it needs the
 * same label, so a sealed text moved to another person or place won't open.
 */
export async function seal(secret: string, label: string, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const locked = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: encoder.encode(label) },
      await keyFrom(secret),
      encoder.encode(text)
    )
  );
  let binary = '';
  for (const byte of [...iv, ...locked]) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Throws if the secret or label is wrong, or if anything was changed. */
export async function unseal(secret: string, label: string, sealed: string): Promise<string> {
  const bytes = Uint8Array.from(atob(sealed), (c) => c.charCodeAt(0));
  const open = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: encoder.encode(label) },
    await keyFrom(secret),
    bytes.slice(12)
  );
  return new TextDecoder().decode(open);
}
