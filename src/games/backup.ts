import { tableBackup } from '../shared/backup.js';
import type { BackupPart } from '../shared/backup.js';

/** Order matters: game_players and game_moves reference games(id). */
export const gamesBackup: BackupPart[] = [
  tableBackup(
    'games',
    ['id'],
    [
      'kind',
      'mode',
      'status',
      'created_by',
      'seed',
      'state_json',
      'move_count',
      'turn_seat',
      'winners_json',
      'bot_level',
      'created_at',
      'updated_at',
    ]
  ),
  tableBackup('game_players', ['game_id', 'seat'], ['account_id', 'is_bot', 'display_name']),
  tableBackup('game_moves', ['game_id', 'number'], ['seat', 'account_id', 'move_json', 'created_at']),
];
