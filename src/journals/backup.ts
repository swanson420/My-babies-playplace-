import { tableBackup } from '../shared/backup.js';
import type { BackupPart } from '../shared/backup.js';

/** Already sealed, and isPrivate: true hides timestamps in backups too. */
export const journalsBackup: BackupPart[] = [
  tableBackup(
    'journal_entries',
    ['id'],
    ['account_id', 'sealed_content', 'created_at', 'updated_at'],
    { isPrivate: true }
  ),
];
