import type { CoinsEnv } from '../coins/index.js';
import type { DrawingsEnv } from '../drawings/index.js';
import type { FilesEnv } from '../files/index.js';
import type { NoticesEnv } from '../notices/index.js';
import { requireFeature } from '../switches/index.js';
import type { SwitchesEnv } from '../switches/index.js';
import { AppError, json, safeDecode, serve } from '../shared/http.js';
import { getRoomLayout, saveRoomLayout } from './layout.js';
import { createNote, deleteNote, ensurePersonExists, listRoomNotes } from './notes.js';
import {
  createPoster,
  deletePoster,
  listRoomPosters,
  updatePoster,
  viewPosterPicture,
} from './posters.js';

export type RoomsEnv = FilesEnv & SwitchesEnv & NoticesEnv & CoinsEnv & DrawingsEnv;

export { roomsBackup } from './backup.js';

function getPathSegments(pathname: string): string[] | null {
  const rest = pathname.replace(/^\/rooms\/?/, '').replace(/\/+$/, '');
  if (!rest) return [];
  const raw = rest.split('/');
  if (raw.some((segment) => segment === '')) return null;
  return raw.map(safeDecode);
}

/** Handles all requests under /rooms/. Always returns a Response. */
export function handleRoomsRequest(request: Request, env: RoomsEnv): Promise<Response> {
  return serve('rooms', request, async () => {
    const url = new URL(request.url);
    const segments = getPathSegments(url.pathname);
    if (segments === null) {
      throw new AppError(404, 'NOT_FOUND', 'Not found.');
    }

    const method = request.method;

    // Static /rooms/me routes first
    if (method === 'PUT' && segments.length === 1 && segments[0] === 'me') {
      const who = await requireFeature(request, env, 'rooms');
      const layout = await saveRoomLayout(request, env, who.id);
      const [posters, notes] = await Promise.all([
        listRoomPosters(env, who.id),
        listRoomNotes(env, who.id),
      ]);
      return json({ ok: true, room: { ...layout, posters, notes } });
    }

    if (method === 'POST' && segments.length === 2 && segments[0] === 'me' && segments[1] === 'posters') {
      const who = await requireFeature(request, env, 'rooms');
      const poster = await createPoster(request, env, who.id);
      return json({ ok: true, poster }, 201);
    }

    if (method === 'PATCH' && segments.length === 3 && segments[0] === 'me' && segments[1] === 'posters') {
      const who = await requireFeature(request, env, 'rooms');
      const poster = await updatePoster(request, env, who.id, segments[2]);
      return json({ ok: true, poster });
    }

    if (method === 'DELETE' && segments.length === 3 && segments[0] === 'me' && segments[1] === 'posters') {
      const who = await requireFeature(request, env, 'rooms');
      await deletePoster(env, who.id, segments[2]);
      return json({ ok: true });
    }

    // Dynamic /rooms/:who routes
    if (method === 'GET' && segments.length === 1) {
      await requireFeature(request, env, 'rooms');
      const targetId = segments[0];
      await ensurePersonExists(env, targetId);
      const [layout, posters, notes] = await Promise.all([
        getRoomLayout(env, targetId),
        listRoomPosters(env, targetId),
        listRoomNotes(env, targetId),
      ]);
      return json({ ok: true, room: { ...layout, posters, notes } });
    }

    if (method === 'GET' && segments.length === 4 && segments[1] === 'posters' && segments[3] === 'picture') {
      await requireFeature(request, env, 'rooms');
      return viewPosterPicture(request, env, segments[0], segments[2]);
    }

    if (method === 'POST' && segments.length === 2 && segments[1] === 'notes') {
      const who = await requireFeature(request, env, 'rooms');
      const note = await createNote(request, env, segments[0], who.id);
      return json({ ok: true, note }, 201);
    }

    if (method === 'DELETE' && segments.length === 3 && segments[1] === 'notes') {
      const who = await requireFeature(request, env, 'rooms');
      await deleteNote(env, segments[0], segments[2], who);
      return json({ ok: true });
    }

    throw new AppError(404, 'NOT_FOUND', 'Not found.');
  });
}
