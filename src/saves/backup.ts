import { tableBackup } from '../shared/backup.js';
import type { BackupPart } from '../shared/backup.js';

export const savesBackup: BackupPart[] = [
  tableBackup(
    'arcade_saves',
    ['id'],
    ['account_id', 'game_id', 'kind', 'number', 'core', 'file_id', 'created_at'],
    { isPrivate: true }
  ),
];
