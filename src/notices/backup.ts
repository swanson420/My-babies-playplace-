import { tableBackup } from '../shared/backup.js';
import type { BackupPart } from '../shared/backup.js';

export const noticesBackup: BackupPart[] = [
  tableBackup('notices', ['account_id', 'key'], ['kind', 'feature', 'created_at']),
];
