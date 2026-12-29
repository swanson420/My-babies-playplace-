import { requireUser } from '../accounts/index.js';
import type { ArcadeEnv } from '../arcade/index.js';
import { requireFeature } from '../switches/index.js';
import { AppError, json, safeDecode, serve } from '../shared/http.js';
import { createSave, listSaves, viewSaveFile } from './saves.js';

export type SavesEnv = ArcadeEnv;

export { savesBackup } from './backup.js';

function getPathSegments(pathname: string): string[] | null {
  const rest = pathname.replace(/^\/saves\/?/, '').replace(/\/+$/, '');
  if (!rest) return [];
  const raw = rest.split('/');
  if (raw.some((segment) => segment === '')) return null;
  return raw.map(safeDecode);
}

/** Handles all requests under /saves/. Always returns a Response. */
export function handleSavesRequest(request: Request, env: SavesEnv): Promise<Response> {
  return serve('saves', request, async () => {
    const url = new URL(request.url);
    const segments = getPathSegments(url.pathname);
    if (segments === null) {
      throw new AppError(404, 'NOT_FOUND', 'Not found.');
    }

    const method = request.method;

    // GET /saves/:gameId
    if (method === 'GET' && segments.length === 1) {
      const who = await requireFeature(request, env, 'arcade');
      const saves = await listSaves(env, who, segments[0]);
      return json({ ok: true, saves });
    }

    // POST /saves/:gameId/:kind (uses requireUser, NOT requireFeature/canPlay!)
    if (method === 'POST' && segments.length === 2) {
      const who = await requireUser(request, env);
      return createSave(request, env, who.id, segments[0], segments[1]);
    }

    // GET /saves/:gameId/:saveId/file
    if (method === 'GET' && segments.length === 3 && segments[2] === 'file') {
      const who = await requireFeature(request, env, 'arcade');
      return viewSaveFile(request, env, who, segments[0], segments[1]);
    }

    throw new AppError(404, 'NOT_FOUND', 'Not found.');
  });
}
