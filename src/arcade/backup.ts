import { tableBackup } from '../shared/backup.js';
import type { BackupPart } from '../shared/backup.js';

/** arcade_games goes first because hidden_from, favorites, and recent reference it. */
export const arcadeBackup: BackupPart[] = [
  tableBackup(
    'arcade_games',
    ['id'],
    ['title', 'console', 'file_id', 'size_bytes', 'cover_file_id', 'is_hidden', 'created_at', 'updated_at']
  ),
  tableBackup('arcade_hidden_from', ['game_id', 'account_id'], []),
  tableBackup('arcade_favorites', ['account_id', 'game_id'], ['created_at']),
  tableBackup('arcade_recent', ['account_id', 'game_id'], ['last_played_at']),
];
