import { tableBackup } from '../shared/backup.js';
import type { BackupPart } from '../shared/backup.js';

export const roomsBackup: BackupPart[] = [
  tableBackup('rooms', ['account_id'], ['color', 'wallpaper', 'things_json', 'updated_at']),
  tableBackup(
    'room_posters',
    ['id'],
    ['account_id', 'file_id', 'drawing_id', 'x', 'y', 'size', 'created_at']
  ),
  tableBackup('room_notes', ['id'], ['room_owner_id', 'author_id', 'text', 'created_at']),
];
