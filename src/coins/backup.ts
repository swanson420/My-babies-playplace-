import { tableBackup } from '../shared/backup.js';
import type { BackupPart } from '../shared/backup.js';

/** Shop items go before owned_items because owned_items references shop_items(id). */
export const coinsBackup: BackupPart[] = [
  tableBackup(
    'shop_items',
    ['id'],
    ['name', 'kind', 'price', 'art', 'file_id', 'is_for_sale', 'created_at', 'updated_at']
  ),
  tableBackup(
    'coin_ledger',
    ['id'],
    ['account_id', 'amount', 'source', 'day_key', 'created_at']
  ),
  tableBackup(
    'owned_items',
    ['account_id', 'item_id'],
    ['purchased_at']
  ),
];
