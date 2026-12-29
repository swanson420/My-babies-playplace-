import { requireFeature } from '../switches/index.js';
import { AppError, json, safeDecode, serve } from '../shared/http.js';
import { deleteEntry, listEntries, saveEntry } from './journals.js';
import type { JournalsEnv } from './journals.js';

export type { JournalsEnv };
export { journalsBackup } from './backup.js';

function getPathSegments(pathname: string): string[] | null {
  const rest = pathname.replace(/^\/journals\/?/, '').replace(/\/+$/, '');
  if (!rest) return [];
  const raw = rest.split('/');
  if (raw.some((segment) => segment === '')) return null;
  return raw.map(safeDecode);
}

/** Handles all requests under /journals/. Always returns a Response. */
export function handleJournalsRequest(request: Request, env: JournalsEnv): Promise<Response> {
  return serve('journals', request, async () => {
    const url = new URL(request.url);
    const segments = getPathSegments(url.pathname);
    if (segments === null) {
      throw new AppError(404, 'NOT_FOUND', 'Not found.');
    }

    const method = request.method;

    // GET /journals
    if (method === 'GET' && segments.length === 0) {
      const who = await requireFeature(request, env, 'journals');
      const entries = await listEntries(request, env, who.id);
      return json({ ok: true, entries, pinResetAt: who.pinResetAt });
    }

    // PUT /journals/:id
    if (method === 'PUT' && segments.length === 1) {
      const who = await requireFeature(request, env, 'journals');
      const entry = await saveEntry(request, env, who.id, segments[0]);
      return json({ ok: true, entry });
    }

    // DELETE /journals/:id
    if (method === 'DELETE' && segments.length === 1) {
      const who = await requireFeature(request, env, 'journals');
      await deleteEntry(env, who.id, segments[0]);
      return json({ ok: true });
    }

    throw new AppError(404, 'NOT_FOUND', 'Not found.');
  });
}
