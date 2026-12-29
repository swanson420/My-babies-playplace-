import { tableBackup } from '../shared/backup.js';
import type { BackupPart } from '../shared/backup.js';

export const musicBackup: BackupPart[] = [
  tableBackup('music_songs', ['id'], ['title', 'artist', 'owner_id', 'file_id', 'created_at', 'updated_at']),
  tableBackup('music_favorites', ['account_id', 'song_id'], ['created_at']),
  tableBackup('music_playlists', ['id'], ['account_id', 'name', 'created_at', 'updated_at']),
  tableBackup('music_playlist_songs', ['playlist_id', 'position'], ['song_id']),
];
