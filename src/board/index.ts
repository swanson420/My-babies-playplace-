import type { DrawingsEnv } from '../drawings/index.js';
import type { FilesEnv } from '../files/index.js';
import { planReadNotice } from '../notices/index.js';
import type { NoticesEnv } from '../notices/index.js';
import { requireFeature } from '../switches/index.js';
import type { SwitchesEnv } from '../switches/index.js';
import { AppError, json, safeDecode, serve } from '../shared/http.js';
import { createPost, deletePost, listBoard, setReaction, viewPostPicture } from './board.js';

export type BoardEnv = FilesEnv & SwitchesEnv & NoticesEnv & DrawingsEnv;

export { boardBackup } from './backup.js';

function getPathSegments(pathname: string): string[] | null {
  const rest = pathname.replace(/^\/board\/?/, '').replace(/\/+$/, '');
  if (!rest) return [];
  const raw = rest.split('/');
  if (raw.some((segment) => segment === '')) return null;
  return raw.map(safeDecode);
}

/** Handles all requests under /board/. Always returns a Response. */
export function handleBoardRequest(request: Request, env: BoardEnv): Promise<Response> {
  return serve('board', request, async () => {
    const url = new URL(request.url);
    const segments = getPathSegments(url.pathname);
    if (segments === null) {
      throw new AppError(404, 'NOT_FOUND', 'Not found.');
    }

    const method = request.method;

    // GET /board
    if (method === 'GET' && segments.length === 0) {
      await requireFeature(request, env, 'board');
      const result = await listBoard(request, env);
      return json({ ok: true, ...result });
    }

    // POST /board
    if (method === 'POST' && segments.length === 0) {
      const who = await requireFeature(request, env, 'board');
      const post = await createPost(request, env, who.id);
      return json({ ok: true, post }, 201);
    }

    // POST /board/read
    if (method === 'POST' && segments.length === 1 && segments[0] === 'read') {
      const who = await requireFeature(request, env, 'board');
      const stmts = planReadNotice(env, who.id, 'board').statements;
      if (stmts.length > 0) await env.DB.batch(stmts);
      return json({ ok: true });
    }

    // DELETE /board/:id
    if (method === 'DELETE' && segments.length === 1) {
      const who = await requireFeature(request, env, 'board');
      await deletePost(env, segments[0], who);
      return json({ ok: true });
    }

    // PUT /board/:id/reaction
    if (method === 'PUT' && segments.length === 2 && segments[1] === 'reaction') {
      const who = await requireFeature(request, env, 'board');
      const post = await setReaction(request, env, segments[0], who.id);
      return json({ ok: true, post });
    }

    // GET /board/:id/picture
    if (method === 'GET' && segments.length === 2 && segments[1] === 'picture') {
      await requireFeature(request, env, 'board');
      return viewPostPicture(request, env, segments[0]);
    }

    throw new AppError(404, 'NOT_FOUND', 'Not found.');
  });
}
