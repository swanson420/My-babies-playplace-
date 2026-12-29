import { tableBackup } from '../shared/backup.js';
import type { BackupPart } from '../shared/backup.js';

/** Drawings and sticker pages are private kid creations, so Backup seals both tables. */
export const drawingsBackup: BackupPart[] = [
  tableBackup(
    'drawings',
    ['id'],
    ['account_id', 'title', 'file_id', 'is_shared', 'created_at', 'updated_at'],
    { isPrivate: true }
  ),
  tableBackup(
    'sticker_pages',
    ['id'],
    ['account_id', 'title', 'stickers_json', 'created_at', 'updated_at'],
    { isPrivate: true }
  ),
];
