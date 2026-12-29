import { requireAdmin } from '../accounts/index.js';
import type { FilesEnv } from '../files/index.js';
import { requireFeature } from '../switches/index.js';
import type { SwitchesEnv } from '../switches/index.js';
import { AppError, json, safeDecode, serve } from '../shared/http.js';
import {
  createSong,
  deletePlaylist,
  deleteSong,
  listPlaylists,
  listSongs,
  savePlaylist,
  setFavorite,
  streamSong,
  updateSong,
} from './music.js';

export type MusicEnv = FilesEnv & SwitchesEnv;

export { musicBackup } from './backup.js';

function getPathSegments(pathname: string): string[] | null {
  const rest = pathname.replace(/^\/music\/?/, '').replace(/\/+$/, '');
  if (!rest) return [];
  const raw = rest.split('/');
  if (raw.some((segment) => segment === '')) return null;
  return raw.map(safeDecode);
}

/** Handles all requests under /music/. Always returns a Response. */
export function handleMusicRequest(request: Request, env: MusicEnv): Promise<Response> {
  return serve('music', request, async () => {
    const url = new URL(request.url);
    const segments = getPathSegments(url.pathname);
    if (segments === null) {
      throw new AppError(404, 'NOT_FOUND', 'Not found.');
    }

    const method = request.method;

    if (method === 'GET' && segments.length === 1 && segments[0] === 'songs') {
      const who = await requireFeature(request, env, 'music');
      return json({ ok: true, songs: await listSongs(env, who) });
    }

    if (method === 'POST' && segments.length === 1 && segments[0] === 'songs') {
      const admin = await requireAdmin(request, env);
      return json({ ok: true, song: await createSong(request, env, admin.id) }, 201);
    }

    if (method === 'PATCH' && segments.length === 2 && segments[0] === 'songs') {
      const admin = await requireAdmin(request, env);
      return json({ ok: true, song: await updateSong(request, env, admin.id, segments[1]) });
    }

    if (method === 'DELETE' && segments.length === 2 && segments[0] === 'songs') {
      await requireAdmin(request, env);
      await deleteSong(env, segments[1]);
      return json({ ok: true });
    }

    if (method === 'GET' && segments.length === 3 && segments[0] === 'songs' && segments[2] === 'audio') {
      const who = await requireFeature(request, env, 'music');
      return streamSong(request, env, who, segments[1]);
    }

    if (method === 'PUT' && segments.length === 3 && segments[0] === 'songs' && segments[2] === 'favorite') {
      const who = await requireFeature(request, env, 'music');
      await setFavorite(request, env, who, segments[1]);
      return json({ ok: true });
    }

    if (method === 'GET' && segments.length === 1 && segments[0] === 'playlists') {
      const who = await requireFeature(request, env, 'music');
      return json({ ok: true, playlists: await listPlaylists(env, who.id) });
    }

    if (method === 'PUT' && segments.length === 2 && segments[0] === 'playlists') {
      const who = await requireFeature(request, env, 'music');
      return json({ ok: true, playlist: await savePlaylist(request, env, who, segments[1]) });
    }

    if (method === 'DELETE' && segments.length === 2 && segments[0] === 'playlists') {
      const who = await requireFeature(request, env, 'music');
      await deletePlaylist(env, who.id, segments[1]);
      return json({ ok: true });
    }

    throw new AppError(404, 'NOT_FOUND', 'Not found.');
  });
}
