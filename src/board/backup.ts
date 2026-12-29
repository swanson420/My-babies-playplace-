import { tableBackup } from '../shared/backup.js';
import type { BackupPart } from '../shared/backup.js';

export const boardBackup: BackupPart[] = [
  tableBackup('board_state', ['id'], ['rev']),
  tableBackup(
    'board_posts',
    ['id'],
    ['account_id', 'text', 'file_id', 'drawing_id', 'had_drawing', 'created_at']
  ),
  tableBackup('board_reactions', ['post_id', 'account_id'], ['emoji', 'updated_at']),
];
