import type { FilesEnv } from '../files/index.js';
import { requireFeature } from '../switches/index.js';
import type { SwitchesEnv } from '../switches/index.js';
import { AppError, json, safeDecode, serve } from '../shared/http.js';
import {
  createDrawing,
  deleteDrawing,
  getDrawing,
  listMyDrawings,
  listSharedDrawings,
  planShareDrawing,
  replaceDrawingPicture,
  respondWithDrawing,
  updateDrawing,
  viewDrawingPicture,
} from './drawings.js';
import { deletePage, listMyPages, savePage } from './pages.js';

export type DrawingsEnv = FilesEnv & SwitchesEnv;

export { getDrawing, planShareDrawing, respondWithDrawing };
export { drawingsBackup } from './backup.js';

function getPathSegments(pathname: string): string[] | null {
  const rest = pathname.replace(/^\/drawings\/?/, '').replace(/\/+$/, '');
  if (!rest) return [];
  const raw = rest.split('/');
  if (raw.some((segment) => segment === '')) return null;
  return raw.map(safeDecode);
}

/** Handles all requests under /drawings/. Always returns a Response. */
export function handleDrawingsRequest(request: Request, env: DrawingsEnv): Promise<Response> {
  return serve('drawings', request, async () => {
    const url = new URL(request.url);
    const segments = getPathSegments(url.pathname);
    if (segments === null) {
      throw new AppError(404, 'NOT_FOUND', 'Not found.');
    }

    const method = request.method;

    // GET /drawings
    if (method === 'GET' && segments.length === 0) {
      const who = await requireFeature(request, env, 'drawings');
      const drawings = await listMyDrawings(env, who.id);
      return json({ ok: true, drawings });
    }

    // POST /drawings
    if (method === 'POST' && segments.length === 0) {
      const who = await requireFeature(request, env, 'drawings');
      const drawing = await createDrawing(request, env, who.id);
      return json({ ok: true, drawing }, 201);
    }

    // GET /drawings/shared
    if (method === 'GET' && segments.length === 1 && segments[0] === 'shared') {
      await requireFeature(request, env, 'drawings');
      const drawings = await listSharedDrawings(env);
      return json({ ok: true, drawings });
    }

    // GET /drawings/pages
    if (method === 'GET' && segments.length === 1 && segments[0] === 'pages') {
      const who = await requireFeature(request, env, 'drawings');
      const pages = await listMyPages(env, who.id);
      return json({ ok: true, pages });
    }

    // PUT /drawings/pages/:id
    if (method === 'PUT' && segments.length === 2 && segments[0] === 'pages') {
      const who = await requireFeature(request, env, 'drawings');
      const page = await savePage(request, env, who.id, segments[1]);
      return json({ ok: true, page });
    }

    // DELETE /drawings/pages/:id
    if (method === 'DELETE' && segments.length === 2 && segments[0] === 'pages') {
      const who = await requireFeature(request, env, 'drawings');
      await deletePage(env, who.id, segments[1]);
      return json({ ok: true });
    }

    // PATCH /drawings/:id
    if (method === 'PATCH' && segments.length === 1) {
      const who = await requireFeature(request, env, 'drawings');
      const drawing = await updateDrawing(request, env, who.id, segments[0]);
      return json({ ok: true, drawing });
    }

    // DELETE /drawings/:id
    if (method === 'DELETE' && segments.length === 1) {
      const who = await requireFeature(request, env, 'drawings');
      await deleteDrawing(env, who.id, segments[0]);
      return json({ ok: true });
    }

    // PUT /drawings/:id/picture
    if (method === 'PUT' && segments.length === 2 && segments[1] === 'picture') {
      const who = await requireFeature(request, env, 'drawings');
      const drawing = await replaceDrawingPicture(request, env, who.id, segments[0]);
      return json({ ok: true, drawing });
    }

    // GET /drawings/:id/picture
    if (method === 'GET' && segments.length === 2 && segments[1] === 'picture') {
      const who = await requireFeature(request, env, 'drawings');
      return viewDrawingPicture(request, env, who.id, segments[0]);
    }

    throw new AppError(404, 'NOT_FOUND', 'Not found.');
  });
}
