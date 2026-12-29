import { requireAdmin } from '../accounts/index.js';
import type { FilesEnv } from '../files/index.js';
import { requireFeature } from '../switches/index.js';
import type { SwitchesEnv } from '../switches/index.js';
import { AppError, json, safeDecode, serve } from '../shared/http.js';
import {
  canPlay,
  createGame,
  deleteGame,
  getGame,
  listGames,
  markPlayed,
  setFavorite,
  setGameCover,
  updateGame,
  viewGameAsset,
} from './arcade.js';

export type ArcadeEnv = FilesEnv & SwitchesEnv;

export { getGame, canPlay };
export { arcadeBackup } from './backup.js';

function getPathSegments(pathname: string): string[] | null {
  const rest = pathname.replace(/^\/arcade\/?/, '').replace(/\/+$/, '');
  if (!rest) return [];
  const raw = rest.split('/');
  if (raw.some((segment) => segment === '')) return null;
  return raw.map(safeDecode);
}

/** Handles all requests under /arcade/. Always returns a Response. */
export function handleArcadeRequest(request: Request, env: ArcadeEnv): Promise<Response> {
  return serve('arcade', request, async () => {
    const url = new URL(request.url);
    const segments = getPathSegments(url.pathname);
    if (segments === null) {
      throw new AppError(404, 'NOT_FOUND', 'Not found.');
    }

    const method = request.method;

    // GET /arcade/games
    if (method === 'GET' && segments.length === 1 && segments[0] === 'games') {
      const who = await requireFeature(request, env, 'arcade');
      const games = await listGames(env, who);
      return json({ ok: true, games });
    }

    // POST /arcade/games
    if (method === 'POST' && segments.length === 1 && segments[0] === 'games') {
      const admin = await requireAdmin(request, env);
      const game = await createGame(request, env, admin.id);
      return json({ ok: true, game }, 201);
    }

    // PATCH /arcade/games/:id
    if (method === 'PATCH' && segments.length === 2 && segments[0] === 'games') {
      const admin = await requireAdmin(request, env);
      const game = await updateGame(request, env, admin.id, segments[1]);
      return json({ ok: true, game });
    }

    // DELETE /arcade/games/:id
    if (method === 'DELETE' && segments.length === 2 && segments[0] === 'games') {
      await requireAdmin(request, env);
      await deleteGame(env, segments[1]);
      return json({ ok: true });
    }

    // PUT /arcade/games/:id/cover
    if (method === 'PUT' && segments.length === 3 && segments[0] === 'games' && segments[2] === 'cover') {
      const admin = await requireAdmin(request, env);
      const game = await setGameCover(request, env, admin.id, segments[1]);
      return json({ ok: true, game });
    }

    // GET /arcade/games/:id/file
    if (method === 'GET' && segments.length === 3 && segments[0] === 'games' && segments[2] === 'file') {
      const who = await requireFeature(request, env, 'arcade');
      return viewGameAsset(request, env, who, segments[1], 'file');
    }

    // GET /arcade/games/:id/cover
    if (method === 'GET' && segments.length === 3 && segments[0] === 'games' && segments[2] === 'cover') {
      const who = await requireFeature(request, env, 'arcade');
      return viewGameAsset(request, env, who, segments[1], 'cover');
    }

    // PUT /arcade/games/:id/favorite
    if (method === 'PUT' && segments.length === 3 && segments[0] === 'games' && segments[2] === 'favorite') {
      const who = await requireFeature(request, env, 'arcade');
      await setFavorite(request, env, who, segments[1]);
      return json({ ok: true });
    }

    // POST /arcade/games/:id/played
    if (method === 'POST' && segments.length === 3 && segments[0] === 'games' && segments[2] === 'played') {
      const who = await requireFeature(request, env, 'arcade');
      await markPlayed(env, who, segments[1]);
      return json({ ok: true });
    }

    throw new AppError(404, 'NOT_FOUND', 'Not found.');
  });
}
