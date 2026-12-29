import { listPeople } from '../accounts/index.js';
import {
  deleteFileObject,
  getFileById,
  getFileResponse,
  planCommitFile,
  planDeleteFile,
  uploadPendingFile,
} from '../files/index.js';
import type { FilesEnv } from '../files/index.js';
import { AppError, readJson } from '../shared/http.js';

const MAX_ID_LENGTH = 64;
const MAX_TITLE_LENGTH = 100;
const MAX_PLAYLIST_SONGS = 200;
const SAFE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
const INVISIBLE_OR_CONTROL_PATTERN = /[\u0000-\u001F\u007F-\u009F\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/;

export interface SongRow {
  id: string;
  title: string;
  artist: string;
  owner_id: string | null;
  file_id: string;
  created_at: number;
  updated_at: number;
}

export interface SongView {
  id: string;
  title: string;
  artist: string;
  ownerId: string | null;
  isFavorite: boolean;
}

export interface PlaylistView {
  id: string;
  name: string;
  songIds: string[];
}

function canSeeSong(who: { id: string; role: 'admin' | 'kid' }, song: SongRow): boolean {
  return who.role === 'admin' || song.owner_id === null || song.owner_id === who.id;
}

function parseId(raw: string | null, code: 'INVALID_SONG' | 'INVALID_PLAYLIST', label: string): string {
  const id = (raw ?? '').trim();
  if (!id || id.length > MAX_ID_LENGTH || !SAFE_ID_PATTERN.test(id)) {
    throw new AppError(400, code, `${label} id must use letters, numbers, dashes, or underscores.`);
  }
  return id;
}

function parseText(
  raw: unknown,
  code: 'INVALID_SONG' | 'INVALID_PLAYLIST',
  label: string,
  required = true
): string {
  if (raw === undefined || raw === null) {
    if (!required) return '';
    throw new AppError(400, code, `${label} is required.`);
  }
  if (typeof raw !== 'string') {
    throw new AppError(400, code, `${label} must be text.`);
  }
  const value = raw.trim();
  if ((required && !value) || [...value].length > MAX_TITLE_LENGTH || (value && INVISIBLE_OR_CONTROL_PATTERN.test(value))) {
    throw new AppError(400, code, `${label} must be valid visible text (up to ${MAX_TITLE_LENGTH} characters).`);
  }
  return value;
}

async function getSongRow(env: FilesEnv, songId: string): Promise<SongRow | null> {
  return env.DB.prepare(
    'SELECT id, title, artist, owner_id, file_id, created_at, updated_at FROM music_songs WHERE id = ?'
  )
    .bind(songId)
    .first<SongRow>();
}

async function buildSongView(env: FilesEnv, song: SongRow, accountId: string): Promise<SongView> {
  const fav = await env.DB.prepare(
    'SELECT 1 AS found FROM music_favorites WHERE account_id = ? AND song_id = ?'
  )
    .bind(accountId, song.id)
    .first<{ found: number }>();
  return {
    id: song.id,
    title: song.title,
    artist: song.artist,
    ownerId: song.owner_id,
    isFavorite: fav !== null,
  };
}

/** Lists songs visible to the caller (family + own, or all for admin). */
export async function listSongs(
  env: FilesEnv,
  who: { id: string; role: 'admin' | 'kid' }
): Promise<SongView[]> {
  const { results: songs } =
    who.role === 'admin'
      ? await env.DB.prepare(
          'SELECT id, title, artist, owner_id, file_id, created_at, updated_at FROM music_songs ORDER BY title COLLATE NOCASE ASC, id ASC'
        ).all<SongRow>()
      : await env.DB.prepare(
          `SELECT id, title, artist, owner_id, file_id, created_at, updated_at
           FROM music_songs
           WHERE owner_id IS NULL OR owner_id = ?
           ORDER BY title COLLATE NOCASE ASC, id ASC`
        )
          .bind(who.id)
          .all<SongRow>();

  const { results: favs } = await env.DB.prepare(
    'SELECT song_id FROM music_favorites WHERE account_id = ?'
  )
    .bind(who.id)
    .all<{ song_id: string }>();
  const favSet = new Set(favs.map((f) => f.song_id));

  return songs.map((s) => ({
    id: s.id,
    title: s.title,
    artist: s.artist,
    ownerId: s.owner_id,
    isFavorite: favSet.has(s.id),
  }));
}

/** Adds a song (admin only). Checks double-tap id before uploading. */
export async function createSong(
  request: Request,
  env: FilesEnv,
  adminId: string
): Promise<SongView> {
  const url = new URL(request.url);
  const id = parseId(url.searchParams.get('id'), 'INVALID_SONG', 'Song');
  const title = parseText(url.searchParams.get('title'), 'INVALID_SONG', 'Title', true);
  const artist = parseText(url.searchParams.get('artist'), 'INVALID_SONG', 'Artist', false);
  const fileName = (url.searchParams.get('fileName') ?? '').trim();
  if (!fileName || fileName.includes('/') || fileName.includes('\\') || INVISIBLE_OR_CONTROL_PATTERN.test(fileName)) {
    throw new AppError(400, 'INVALID_SONG', 'Please provide a valid song file name.');
  }

  const rawOwner = (url.searchParams.get('ownerId') ?? '').trim();
  const ownerId = rawOwner ? rawOwner : null;
  if (ownerId !== null) {
    const people = await listPeople(env);
    if (!people.some((p) => p.id === ownerId)) {
      throw new AppError(400, 'INVALID_SONG', 'Unknown song owner.');
    }
  }

  const existing = await getSongRow(env, id);
  if (existing) return buildSongView(env, existing, adminId);

  const file = await uploadPendingFile(
    env,
    {
      kind: 'song',
      originalName: fileName,
      scope: ownerId === null ? 'family' : 'personal',
      ownerId,
      createdBy: adminId,
    },
    request.body,
    Number(request.headers.get('content-length'))
  );

  const now = Date.now();
  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO music_songs (id, title, artist, owner_id, file_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).bind(id, title, artist, ownerId, file.id, now, now),
      ...planCommitFile(env, file.id).statements,
    ]);
  } catch (err) {
    const raced = await getSongRow(env, id);
    if (raced) return buildSongView(env, raced, adminId);
    throw err;
  }

  const saved = await getSongRow(env, id);
  if (!saved) throw new AppError(500, 'SERVER_ERROR', 'Could not save that song.');
  return buildSongView(env, saved, adminId);
}

interface UpdateSongBody {
  title?: unknown;
  artist?: unknown;
}

/** Renames a song or updates its artist (admin only). */
export async function updateSong(
  request: Request,
  env: FilesEnv,
  adminId: string,
  songId: string
): Promise<SongView> {
  const existing = await getSongRow(env, songId);
  if (!existing) throw new AppError(404, 'NOT_FOUND', 'That song could not be found.');

  const body = await readJson<UpdateSongBody>(request);
  const nextTitle =
    body.title === undefined ? existing.title : parseText(body.title, 'INVALID_SONG', 'Title', true);
  const nextArtist =
    body.artist === undefined ? existing.artist : parseText(body.artist, 'INVALID_SONG', 'Artist', false);

  await env.DB.prepare(
    'UPDATE music_songs SET title = ?, artist = ?, updated_at = ? WHERE id = ?'
  )
    .bind(nextTitle, nextArtist, Date.now(), songId)
    .run();

  const updated = (await getSongRow(env, songId)) ?? existing;
  return buildSongView(env, updated, adminId);
}

/** Deletes a song (admin only). CASCADE removes it from playlists and favorites. */
export async function deleteSong(env: FilesEnv, songId: string): Promise<void> {
  const existing = await getSongRow(env, songId);
  if (!existing) throw new AppError(404, 'NOT_FOUND', 'That song could not be found.');

  const file = await getFileById(env, existing.file_id);
  const [deleteResult] = await env.DB.batch([
    env.DB.prepare('DELETE FROM music_songs WHERE id = ?').bind(songId),
    ...planDeleteFile(env, existing.file_id).statements,
  ]);
  if ((deleteResult?.meta?.changes ?? 0) === 1 && file?.r2Key) {
    await deleteFileObject(env, file.r2Key);
  }
}

/**
 * Sends a song's audio response untouched from getFileResponse
 * so 206 Byte-Range seeking keeps working on iPhones.
 */
export async function streamSong(
  request: Request,
  env: FilesEnv,
  who: { id: string; role: 'admin' | 'kid' },
  songId: string
): Promise<Response> {
  const song = await getSongRow(env, songId);
  if (!song || !canSeeSong(who, song)) {
    throw new AppError(404, 'NOT_FOUND', 'That song could not be found.');
  }
  return getFileResponse(request, env, song.file_id);
}

interface FavoriteBody {
  isFavorite?: unknown;
}

export async function setFavorite(
  request: Request,
  env: FilesEnv,
  who: { id: string; role: 'admin' | 'kid' },
  songId: string
): Promise<void> {
  const song = await getSongRow(env, songId);
  if (!song || !canSeeSong(who, song)) {
    throw new AppError(404, 'NOT_FOUND', 'That song could not be found.');
  }
  const body = await readJson<FavoriteBody>(request);
  if (typeof body.isFavorite !== 'boolean') {
    throw new AppError(400, 'INVALID_SONG', 'isFavorite must be true or false.');
  }
  if (body.isFavorite) {
    await env.DB.prepare(
      'INSERT OR IGNORE INTO music_favorites (account_id, song_id, created_at) VALUES (?, ?, ?)'
    )
      .bind(who.id, songId, Date.now())
      .run();
  } else {
    await env.DB.prepare('DELETE FROM music_favorites WHERE account_id = ? AND song_id = ?')
      .bind(who.id, songId)
      .run();
  }
}

/** Lists caller's own playlists with songIds in order. */
export async function listPlaylists(env: FilesEnv, accountId: string): Promise<PlaylistView[]> {
  const { results: playlists } = await env.DB.prepare(
    'SELECT id, name FROM music_playlists WHERE account_id = ? ORDER BY name COLLATE NOCASE ASC, id ASC'
  )
    .bind(accountId)
    .all<{ id: string; name: string }>();

  if (playlists.length === 0) return [];

  const { results: entries } = await env.DB.prepare(
    `SELECT ps.playlist_id, ps.song_id
     FROM music_playlist_songs ps
     JOIN music_playlists p ON p.id = ps.playlist_id
     WHERE p.account_id = ?
     ORDER BY ps.playlist_id ASC, ps.position ASC`
  )
    .bind(accountId)
    .all<{ playlist_id: string; song_id: string }>();

  const songsByPlaylist = new Map<string, string[]>();
  for (const e of entries) {
    const list = songsByPlaylist.get(e.playlist_id) ?? [];
    list.push(e.song_id);
    songsByPlaylist.set(e.playlist_id, list);
  }

  return playlists.map((p) => ({
    id: p.id,
    name: p.name,
    songIds: songsByPlaylist.get(p.id) ?? [],
  }));
}

interface PutPlaylistBody {
  name?: unknown;
  songIds?: unknown;
}

/** Saves a playlist as a whole in one D1 batch. Checks visibility in one query (no 100-? limit issue). */
export async function savePlaylist(
  request: Request,
  env: FilesEnv,
  who: { id: string; role: 'admin' | 'kid' },
  rawPlaylistId: string
): Promise<PlaylistView> {
  const playlistId = parseId(rawPlaylistId, 'INVALID_PLAYLIST', 'Playlist');
  const body = await readJson<PutPlaylistBody>(request);
  const name = parseText(body.name, 'INVALID_PLAYLIST', 'Playlist name', true);

  if (!Array.isArray(body.songIds) || body.songIds.length > MAX_PLAYLIST_SONGS) {
    throw new AppError(400, 'INVALID_PLAYLIST', `A playlist can hold at most ${MAX_PLAYLIST_SONGS} songs.`);
  }
  const songIds: string[] = [];
  for (const item of body.songIds) {
    if (typeof item !== 'string' || !item.trim()) {
      throw new AppError(400, 'INVALID_PLAYLIST', 'Each song id must be text.');
    }
    songIds.push(item.trim());
  }

  const existing = await env.DB.prepare(
    'SELECT id, account_id FROM music_playlists WHERE id = ?'
  )
    .bind(playlistId)
    .first<{ id: string; account_id: string }>();

  if (existing && existing.account_id !== who.id) {
    throw new AppError(404, 'NOT_FOUND', 'That playlist could not be found.');
  }

  // Load visible songs in one query so up to 200 songIds never hit D1's 100-? cap.
  const { results: visibleRows } =
    who.role === 'admin'
      ? await env.DB.prepare('SELECT id FROM music_songs').all<{ id: string }>()
      : await env.DB.prepare('SELECT id FROM music_songs WHERE owner_id IS NULL OR owner_id = ?')
          .bind(who.id)
          .all<{ id: string }>();
  const visibleSet = new Set(visibleRows.map((r) => r.id));

  for (const songId of songIds) {
    if (!visibleSet.has(songId)) {
      throw new AppError(404, 'NOT_FOUND', 'One of those songs could not be found.');
    }
  }

  const now = Date.now();
  await env.DB.batch([
    // If the id turns out to be somebody else's, account_id comes out null, which the table refuses.
    env.DB.prepare(
      `INSERT INTO music_playlists (id, account_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         account_id = CASE WHEN account_id = excluded.account_id THEN account_id END,
         name = excluded.name,
         updated_at = excluded.updated_at`
    ).bind(playlistId, who.id, name, now, now),
    env.DB.prepare('DELETE FROM music_playlist_songs WHERE playlist_id = ?').bind(playlistId),
    // One statement for all 200 songs, because D1 only allows so many for each request.
    env.DB.prepare(
      'INSERT INTO music_playlist_songs (playlist_id, position, song_id) SELECT ?, key, value FROM json_each(?)'
    ).bind(playlistId, JSON.stringify(songIds)),
  ]);
  return { id: playlistId, name, songIds };
}

export async function deletePlaylist(
  env: FilesEnv,
  accountId: string,
  playlistId: string
): Promise<void> {
  const result = await env.DB.prepare(
    'DELETE FROM music_playlists WHERE id = ? AND account_id = ?'
  )
    .bind(playlistId, accountId)
    .run();
  if ((result.meta.changes ?? 0) === 0) {
    throw new AppError(404, 'NOT_FOUND', 'That playlist could not be found.');
  }
}
