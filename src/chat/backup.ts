import { tableBackup } from '../shared/backup.js';
import type { BackupPart } from '../shared/backup.js';

/** Every chat table is private so the parent cannot read private chats in a backup file. */
export const chatBackup: BackupPart[] = [
  tableBackup('chats', ['id'], ['member_a', 'member_b', 'rev', 'created_at'], { isPrivate: true }),
  tableBackup(
    'chat_messages',
    ['id'],
    ['chat_id', 'sender_id', 'text', 'created_at', 'rev'],
    { isPrivate: true }
  ),
  tableBackup('chat_deletions', ['account_id', 'message_id'], ['deleted_at'], { isPrivate: true }),
  tableBackup('chat_reactions', ['message_id', 'account_id'], ['emoji', 'updated_at'], {
    isPrivate: true,
  }),
];
