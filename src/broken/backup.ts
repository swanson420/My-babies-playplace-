import { tableBackup } from '../shared/backup.js';
import type { BackupPart } from '../shared/backup.js';

/** Every bug report sent by the family. */
export const brokenBackup: BackupPart[] = [
  tableBackup(
    'broken_reports',
    ['id'],
    ['reporter_id', 'text', 'screen', 'is_fixed', 'fixed_at', 'created_at']
  ),
];
